// Hand-written API bindings for newsletter drafts -- same reasoning as
// src/lib/newsletterEditApi.ts.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, customFetch } from "@/lib/api-client/custom-fetch";
import type { NewsletterForm } from "@/lib/unsavedNewsletter";

export interface SavedDraft {
  id: number;
  title: string;
  topic: string;
  description: string;
  themeId: number | null;
  /** Null while no PDF has been chosen. */
  pdfName: string | null;
  updatedAt: string;
  updatedByAdminEmail: string | null;
}

export const NEWSLETTER_DRAFTS_QUERY_KEY = ["/api/newsletter-drafts"] as const;

export function useNewsletterDrafts() {
  return useQuery({
    queryKey: NEWSLETTER_DRAFTS_QUERY_KEY,
    queryFn: async () =>
      (await customFetch<{ drafts: SavedDraft[] }>("/api/newsletter-drafts", { method: "GET" })).drafts,
    // Once the server has answered, asking again won't change its mind.
    retry: (failures, err) => !(err instanceof ApiError) && failures < 2,
  });
}

interface SaveDraftInput {
  form: NewsletterForm;
  /** The draft being changed; null saves a new one. */
  draft: SavedDraft | null;
  /** Whether the form's PDF differs from the draft's. */
  pdfChanged: boolean;
}

async function saveDraft({ form, draft, pdfChanged }: SaveDraftInput): Promise<SavedDraft> {
  const send = (method: "POST" | "PATCH", url: string, pdf: File | null) => {
    const body = new FormData();
    body.append("title", form.title);
    body.append("topic", form.topic);
    body.append("description", form.description);
    body.append("themeId", form.themeId);
    if (pdf) body.append("pdf", pdf);
    return customFetch<SavedDraft>(url, { method, body });
  };

  if (draft) {
    try {
      return await send("PATCH", `/api/newsletter-drafts/${draft.id}`, pdfChanged ? form.pdf : null);
    } catch (err) {
      // Deleted by someone else in the meantime: save it as a new draft instead.
      if (!(err instanceof ApiError && err.status === 404)) throw err;
    }
  }
  return send("POST", "/api/newsletter-drafts", form.pdf);
}

export function useSaveDraft() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: saveDraft,
    onSettled: () => queryClient.invalidateQueries({ queryKey: NEWSLETTER_DRAFTS_QUERY_KEY }),
  });
}

export function useDeleteDraft() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: number) =>
      customFetch<{ message: string }>(`/api/newsletter-drafts/${id}`, { method: "DELETE" }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: NEWSLETTER_DRAFTS_QUERY_KEY }),
  });
}

export async function downloadDraftPdf(draft: SavedDraft): Promise<File> {
  const res = await fetch(`/api/newsletter-drafts/${draft.id}/pdf`);
  if (!res.ok) throw new Error(`Couldn't load the draft's PDF (${res.status})`);
  return new File([await res.blob()], draft.pdfName ?? "newsletter.pdf", { type: "application/pdf" });
}

export function describeDraftError(err: unknown): string {
  if (err instanceof ApiError) {
    // Sent by Vercel itself, before the request reaches the app.
    if (err.status === 413) return "This PDF is too large. Compress it to under 4.5 MB and try again.";
    const message = (err.data as { error?: unknown } | null)?.error;
    if (typeof message === "string") return message;
  }
  return "Couldn't reach the server. Check your connection and try again.";
}
