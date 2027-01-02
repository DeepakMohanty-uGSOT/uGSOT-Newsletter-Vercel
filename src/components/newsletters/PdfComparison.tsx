import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, Download, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatFileSize } from "@/lib/pdfCompression";

interface PdfComparisonProps {
  original: File;
  compressed: File;
  onBack: () => void;
  onContinue: () => void;
}

/** The original and the smaller PDF next to each other, to check that nothing was lost. */
export function PdfComparison({ original, compressed, onBack, onContinue }: PdfComparisonProps) {
  return (
    <div className="space-y-4">
      <div className="grid gap-4 md:grid-cols-2">
        <PdfPane label="Original" pdf={original} />
        <PdfPane
          label="Compressed"
          pdf={compressed}
          downloadName={compressed.name.replace(/(\.pdf)?$/i, "-compressed.pdf")}
        />
      </div>
      <div className="flex justify-between gap-2">
        <Button type="button" variant="outline" onClick={onBack}>
          <ArrowLeft />
          Back
        </Button>
        <Button type="button" onClick={onContinue}>
          Continue
          <ArrowRight />
        </Button>
      </div>
    </div>
  );
}

function PdfPane({ label, pdf, downloadName }: { label: string; pdf: File; downloadName?: string }) {
  const url = useFileUrl(pdf);
  return (
    <section aria-label={label} className="min-w-0 space-y-2">
      <div className="flex min-h-9 flex-wrap items-center gap-x-2">
        <h3 className="font-medium">{label}</h3>
        <p className="mr-auto text-sm text-muted-foreground">{formatFileSize(pdf.size)}</p>
        <Button asChild variant="ghost" size="sm">
          <a href={url} target="_blank" rel="noreferrer">
            <ExternalLink />
            Open
          </a>
        </Button>
        {downloadName && (
          <Button asChild variant="ghost" size="sm">
            <a href={url} download={downloadName}>
              <Download />
              Download
            </a>
          </Button>
        )}
      </div>
      {/* As tall as the dialog has room for. */}
      <div className="h-[calc(90vh-19rem)] min-h-64 overflow-hidden rounded-md border bg-muted">
        {navigator.pdfViewerEnabled === false ? (
          <p className="flex h-full items-center justify-center p-6 text-center text-sm text-muted-foreground">
            This browser can't show PDFs here. Use Open to see it.
          </p>
        ) : (
          url && <iframe title={`${label} PDF`} src={`${url}#navpanes=0&view=FitH`} className="h-full w-full border-0" />
        )}
      </div>
    </section>
  );
}

/** An address for a file that's only in this browser. */
function useFileUrl(file: File): string | undefined {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    const fileUrl = URL.createObjectURL(file);
    setUrl(fileUrl);
    return () => URL.revokeObjectURL(fileUrl);
  }, [file]);
  return url;
}
