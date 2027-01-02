// Runs the compressor away from the page, which would freeze while it works.
import { compressPdf, type Quality } from "./compress";

export interface CompressionJob {
  file: File;
  quality: Quality;
  maxBytes: number;
}

export type CompressionMessage =
  | { type: "progress"; fraction: number }
  | { type: "done"; data: Uint8Array<ArrayBuffer> }
  | { type: "failed"; reason: "locked" | "unreadable" };

const send = (message: CompressionMessage, transfer: Transferable[] = []) => self.postMessage(message, { transfer });

self.onmessage = async ({ data: { file, quality, maxBytes } }: MessageEvent<CompressionJob>) => {
  try {
    const original = new Uint8Array(await file.arrayBuffer());
    const smaller = await compressPdf(original, quality, maxBytes, (fraction) => send({ type: "progress", fraction }));
    const data = smaller as Uint8Array<ArrayBuffer>;
    send({ type: "done", data }, [data.buffer]);
  } catch (err) {
    console.warn("Couldn't compress the PDF", err);
    const isLocked = err instanceof Error && err.message.includes("is encrypted");
    send({ type: "failed", reason: isLocked ? "locked" : "unreadable" });
  }
};
