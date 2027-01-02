import { useEffect, useRef, useState } from "react";
import { ArrowRight, FileText, FileUp, TriangleAlert } from "lucide-react";
import { PdfComparison } from "@/components/newsletters/PdfComparison";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  CompressionError,
  MAX_UPLOAD_BYTES,
  compressPdfFile,
  formatFileSize,
  type Quality,
} from "@/lib/pdfCompression";
import { cn } from "@/lib/utils";

const QUALITIES: { value: Quality; label: string }[] = [
  { value: "best", label: "Best quality (larger file)" },
  { value: "balanced", label: "Balanced (recommended)" },
  { value: "smallest", label: "Smallest file" },
];

type Work =
  | { status: "working"; fraction: number }
  | { status: "done"; pdf: File }
  | { status: "failed"; message: string };

interface PdfCompressorProps {
  /** Whether to show the smaller PDF next to the original, instead of the compressor. */
  isPreviewing: boolean;
  onPreviewingChange: (isPreviewing: boolean) => void;
  /** Called with the smaller PDF. The original is let go of. */
  onDone: (pdf: File) => void;
}

/** Makes a PDF small enough to upload. All of it happens in this browser. */
export function PdfCompressor({ isPreviewing, onPreviewingChange, onDone }: PdfCompressorProps) {
  const [original, setOriginal] = useState<File | null>(null);
  const [quality, setQuality] = useState<Quality>("balanced");
  const [work, setWork] = useState<Work | null>(null);
  const [isDropping, setIsDropping] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!original) return;
    const controller = new AbortController();
    setWork({ status: "working", fraction: 0 });
    compressPdfFile(original, quality, {
      signal: controller.signal,
      onProgress: (fraction) => {
        if (!controller.signal.aborted) setWork({ status: "working", fraction });
      },
    }).then(
      (pdf) => {
        if (!controller.signal.aborted) setWork({ status: "done", pdf });
      },
      (err: unknown) => {
        if (controller.signal.aborted) return;
        setWork({ status: "failed", message: err instanceof CompressionError ? err.message : "Something went wrong. Try again." });
      },
    );
    return () => controller.abort();
  }, [original, quality]);

  const choose = (file: File | undefined) => {
    if (!file) return;
    if (!/\.pdf$/i.test(file.name) && file.type !== "application/pdf") {
      setOriginal(null);
      setWork({ status: "failed", message: "Only PDF files can be used." });
      return;
    }
    setOriginal(file);
  };

  const pickFile = () => fileInput.current?.click();
  const isTooLarge = work?.status === "done" && work.pdf.size > MAX_UPLOAD_BYTES;

  if (isPreviewing && original && work?.status === "done") {
    return (
      <PdfComparison
        original={original}
        compressed={work.pdf}
        onBack={() => onPreviewingChange(false)}
        onContinue={() => onDone(work.pdf)}
      />
    );
  }

  return (
    <div className="space-y-4">
      <input
        ref={fileInput}
        id="original-pdf"
        type="file"
        accept=".pdf,application/pdf"
        aria-label="Original PDF"
        className="sr-only"
        tabIndex={-1}
        onChange={(e) => {
          choose(e.target.files?.[0]);
          e.target.value = ""; // So that choosing the same file again counts as a change.
        }}
      />

      {original ? (
        <div className="space-y-4 rounded-md border p-4">
          <div className="flex items-start gap-3">
            <FileText className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" />
            <div className="min-w-0 flex-1">
              <p className="break-words text-sm font-medium">{original.name}</p>
              <p className="text-sm text-muted-foreground">Original: {formatFileSize(original.size)}</p>
            </div>
            <Button type="button" variant="ghost" size="sm" onClick={pickFile}>Change</Button>
          </div>
          {work?.status === "working" && (
            <div className="space-y-2">
              <Progress value={Math.max(4, work.fraction * 100)} aria-label="Compressing" />
              <p className="text-sm text-muted-foreground">Compressing...</p>
            </div>
          )}
          {work?.status === "done" && <Result original={original} pdf={work.pdf} isTooLarge={isTooLarge} />}
        </div>
      ) : (
        <button
          type="button"
          className={cn(
            "flex w-full flex-col items-center gap-2 rounded-md border border-dashed px-4 py-10 text-center transition-colors hover:bg-secondary/30",
            isDropping && "border-primary bg-primary/10",
          )}
          onClick={pickFile}
          onDragOver={(e) => {
            e.preventDefault();
            setIsDropping(true);
          }}
          onDragLeave={() => setIsDropping(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDropping(false);
            choose(e.dataTransfer.files[0]);
          }}
        >
          <FileUp className="h-8 w-8 text-muted-foreground" />
          <span className="font-medium">Choose the original PDF, or drop it here</span>
          <span className="text-sm text-muted-foreground">
            It stays on your computer. Only the smaller copy is uploaded.
          </span>
        </button>
      )}

      {work?.status === "failed" && (
        <p role="alert" className="flex gap-2 text-sm text-destructive">
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
          {work.message}
        </p>
      )}

      <div className="space-y-2">
        <Label htmlFor="pdf-quality">Picture quality</Label>
        <Select value={quality} onValueChange={(value) => setQuality(value as Quality)}>
          <SelectTrigger id="pdf-quality"><SelectValue /></SelectTrigger>
          <SelectContent>
            {QUALITIES.map(({ value, label }) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
          </SelectContent>
        </Select>
        <p className="text-xs text-muted-foreground">Only pictures are compressed. Text stays sharp and links keep working.</p>
      </div>

      <div className="flex justify-end">
        <Button
          type="button"
          disabled={work?.status !== "done" || isTooLarge}
          onClick={() => onPreviewingChange(true)}
        >
          Continue
          <ArrowRight />
        </Button>
      </div>
    </div>
  );
}

function Result({ original, pdf, isTooLarge }: { original: File; pdf: File; isTooLarge: boolean }) {
  const saved = Math.round((1 - pdf.size / original.size) * 100);
  return (
    <div className="space-y-3 border-t pt-4" aria-live="polite">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <p className="text-2xl font-bold">{formatFileSize(pdf.size)}</p>
        <p className="text-sm text-muted-foreground">
          {saved > 0 ? `${saved}% smaller than the original` : "Already as small as it can get"}
        </p>
      </div>
      {isTooLarge && (
        <p role="alert" className="text-sm text-destructive">
          This is still too large to upload. The limit is {formatFileSize(MAX_UPLOAD_BYTES)}. Use fewer pictures in the
          original, or split it into two PDFs.
        </p>
      )}
    </div>
  );
}
