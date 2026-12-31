import { useState } from "react";
import { Download, ExternalLink, Loader2 } from "lucide-react";
import { newsletterPdfUrl } from "@/lib/newsletterEditApi";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

interface PdfViewerDialogProps {
  /** The newsletter whose PDF to show; null keeps the dialog closed. */
  newsletter: { id: number; title: string } | null;
  onClose: () => void;
}

export function PdfViewerDialog({ newsletter, onClose }: PdfViewerDialogProps) {
  return (
    <Dialog open={!!newsletter} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="flex h-[92vh] max-w-5xl flex-col">
        {newsletter && (
          <>
            <DialogHeader className="pr-8">
              <DialogTitle className="leading-snug">{newsletter.title}</DialogTitle>
              <DialogDescription>The PDF attached to this newsletter's email.</DialogDescription>
            </DialogHeader>
            <div className="flex flex-wrap gap-2">
              <Button asChild variant="outline" size="sm">
                <a href={newsletterPdfUrl(newsletter.id)} target="_blank" rel="noopener noreferrer">
                  <ExternalLink />
                  Open in New Tab
                </a>
              </Button>
              <Button asChild variant="outline" size="sm">
                <a href={newsletterPdfUrl(newsletter.id, { download: true })}>
                  <Download />
                  Download
                </a>
              </Button>
            </div>
            <PdfFrame key={newsletter.id} newsletter={newsletter} />
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function PdfFrame({ newsletter }: { newsletter: { id: number; title: string } }) {
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");

  // On success the API redirects to storage on another origin, whose document
  // we aren't allowed to read. Being able to read it means we're still on our
  // own origin, i.e. the API answered with a JSON error instead.
  const handleLoad = (e: React.SyntheticEvent<HTMLIFrameElement>) => {
    setStatus(e.currentTarget.contentDocument ? "error" : "ready");
  };

  return (
    <div className="relative min-h-0 flex-1 overflow-hidden rounded-md border bg-muted">
      {status !== "error" && (
        <iframe
          title={`${newsletter.title} (PDF)`}
          src={newsletterPdfUrl(newsletter.id)}
          onLoad={handleLoad}
          className="h-full w-full border-0"
        />
      )}
      {status !== "ready" && (
        <div className="absolute inset-0 flex items-center justify-center bg-muted p-6 text-center text-sm text-muted-foreground">
          {status === "loading" ? (
            <Loader2 className="h-6 w-6 animate-spin" aria-label="Loading PDF" />
          ) : (
            "This PDF couldn't be loaded. Try again, or upload it again using Edit."
          )}
        </div>
      )}
    </div>
  );
}
