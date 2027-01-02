import type { Quality } from "./compress";
import type { CompressionJob, CompressionMessage } from "./worker";

export type { Quality };

/** The live website can't receive more than 4.5 MB at once. This leaves room for the rest of the form. */
export const MAX_UPLOAD_BYTES = 4_400_000;

/** Its message is written for the person using the website. */
export class CompressionError extends Error {}

const FAILURES = {
  locked: "This PDF is locked with a password. Remove the password and try again.",
  unreadable: "This file couldn't be read. Check that it opens as a PDF and try again.",
};

/**
 * Makes a smaller copy of a PDF, in this browser. The original isn't sent or
 * saved anywhere. Returns the original itself if it can't get any smaller.
 */
export function compressPdfFile(
  file: File,
  quality: Quality,
  { signal, onProgress }: { signal: AbortSignal; onProgress: (fraction: number) => void },
): Promise<File> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    const stop = () => {
      worker.terminate();
      signal.removeEventListener("abort", cancel);
    };
    const fail = (error: unknown) => {
      stop();
      reject(error);
    };
    const cancel = () => fail(signal.reason);
    if (signal.aborted) return cancel();
    signal.addEventListener("abort", cancel);

    worker.onerror = () => fail(new CompressionError("The compressor stopped working. Try again, or use a smaller PDF."));
    worker.onmessage = ({ data: message }: MessageEvent<CompressionMessage>) => {
      if (message.type === "progress") onProgress(message.fraction);
      else if (message.type === "failed") fail(new CompressionError(FAILURES[message.reason]));
      else {
        stop();
        resolve(message.data.length < file.size ? new File([message.data], file.name, { type: "application/pdf" }) : file);
      }
    };
    worker.postMessage({ file, quality, maxBytes: MAX_UPLOAD_BYTES } satisfies CompressionJob);
  });
}

export function formatFileSize(bytes: number): string {
  return bytes < 1_000_000 ? `${Math.max(1, Math.round(bytes / 1000))} KB` : `${(bytes / 1_000_000).toFixed(1)} MB`;
}
