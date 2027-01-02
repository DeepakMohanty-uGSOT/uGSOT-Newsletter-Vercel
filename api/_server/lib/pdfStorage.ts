// Where newsletter PDFs are kept: a private bucket in Supabase Storage.
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { logger } from "./logger.js";

const SUPABASE_URL = process.env.SUPABASE_URL ?? "";
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const SUPABASE_STORAGE_BUCKET = process.env.SUPABASE_STORAGE_BUCKET ?? "";

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY || !SUPABASE_STORAGE_BUCKET) {
  throw new Error("SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, and SUPABASE_STORAGE_BUCKET are required");
}

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

function normalizeStoragePath(value: string): string {
  if (value.startsWith("newsletters/")) return value;
  const filename = value.split("/").pop() ?? "";
  if (!filename) throw new Error("Invalid storage path");
  return `newsletters/${filename}`;
}

export async function uploadPdfToStorage(buffer: Buffer, originalName: string): Promise<string> {
  const id = randomUUID();
  const safeName = originalName.replace(/[^a-zA-Z0-9._-]/g, "_");
  const storagePath = `newsletters/${id}-${safeName}`;

  const { error } = await supabase.storage
    .from(SUPABASE_STORAGE_BUCKET)
    .upload(storagePath, buffer, { contentType: "application/pdf", upsert: false });

  if (error) throw new Error(`Supabase storage upload failed: ${error.message}`);
  return storagePath;
}

// Best-effort: supabase-js reports storage failures via `error` rather than
// throwing, and a leftover file is never worth failing the request over.
export async function removePdfFromStorage(storagePath: string): Promise<void> {
  try {
    const { error } = await supabase.storage.from(SUPABASE_STORAGE_BUCKET).remove([normalizeStoragePath(storagePath)]);
    if (error) throw error;
  } catch (err) {
    logger.warn({ err, storagePath }, "Failed to remove PDF from storage");
  }
}

export async function downloadPdfBuffer(storagePath: string): Promise<Buffer> {
  const normalized = normalizeStoragePath(storagePath);
  logger.info({ storagePath: normalized, bucket: SUPABASE_STORAGE_BUCKET }, "Downloading PDF from Supabase");

  const { data, error } = await supabase.storage
    .from(SUPABASE_STORAGE_BUCKET)
    .download(normalized);

  if (error || !data) {
    throw new Error(`Supabase storage download failed: ${error?.message ?? "No data returned"}`);
  }

  const buf = Buffer.from(await data.arrayBuffer());
  logger.info({ bytes: buf.length }, "PDF downloaded successfully");
  return buf;
}

/**
 * A link that opens the PDF for the next 10 minutes. With `downloadName`, the
 * browser saves it under that name instead of showing it.
 */
export async function createPdfLink(storagePath: string, downloadName?: string): Promise<string> {
  const { data, error } = await supabase.storage
    .from(SUPABASE_STORAGE_BUCKET)
    .createSignedUrl(normalizeStoragePath(storagePath), 60 * 10, downloadName ? { download: downloadName } : undefined);
  if (error || !data?.signedUrl) throw new Error(`Failed to create signed URL: ${error?.message ?? "No URL returned"}`);
  return data.signedUrl;
}
