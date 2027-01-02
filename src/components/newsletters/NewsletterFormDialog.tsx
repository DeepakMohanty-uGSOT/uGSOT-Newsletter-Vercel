import { useEffect, useState } from "react";
import { FileText, FileUp, Loader2 } from "lucide-react";
import { FillWithAi } from "@/components/newsletters/FillWithAi";
import { PdfCompressor } from "@/components/newsletters/PdfCompressor";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useAiFill } from "@/hooks/use-ai-fill";
import { useNewsletterForm } from "@/hooks/use-newsletter-form";
import { useToast } from "@/hooks/use-toast";
import { useUploadNewsletter } from "@/hooks/use-upload";
import { describeDraftError, useSaveDraft, type SavedDraft } from "@/lib/newsletterDraftsApi";
import { formatFileSize } from "@/lib/pdfCompression";
import { useListThemes } from "@/lib/themeApi";
import { unsavedSlot, type NewsletterForm } from "@/lib/unsavedNewsletter";
import { cn } from "@/lib/utils";

type Step = "pdf" | "preview" | "details";

interface NewsletterFormDialogProps {
  adminEmail: string;
  /** The draft to carry on with; null starts a new newsletter. */
  draft: SavedDraft | null;
  onClose: () => void;
  onUploaded?: () => void;
}

/** The form for uploading a newsletter. Show it only while it's open: it always starts from what's saved. */
export function NewsletterFormDialog({ adminEmail, draft, onClose, onUploaded }: NewsletterFormDialogProps) {
  const { toast } = useToast();
  const { data: themesData } = useListThemes();
  const { uploadNewsletter, isUploading } = useUploadNewsletter();
  const saveMutation = useSaveDraft();
  const { form, setForm, isLoading, hasChanges, pdfChanged, wasRestored, pdfMissing, startOver, forget } =
    useNewsletterForm(unsavedSlot(adminEmail, draft?.id), draft);
  const ai = useAiFill({
    pdf: form.pdf,
    details: form,
    onFill: (update) => setForm((current) => (current.pdf === form.pdf ? { ...current, ...update(current) } : current)),
  });

  // Null until someone moves between the steps: a new newsletter starts with its
  // PDF, one that was already begun with its details.
  const [chosenStep, setStep] = useState<Step | null>(null);
  const step = chosenStep ?? (draft || hasChanges ? "details" : "pdf");

  const edit = (changes: Partial<NewsletterForm>) => {
    setForm((current) => ({ ...current, ...changes }));
    setStep("details"); // Emptying the last field mustn't lead back to the PDF.
  };

  const [isAsking, setIsAsking] = useState(false);
  const [saveWhenRead, setSaveWhenRead] = useState(false);
  const isSaving = saveMutation.isPending || saveWhenRead;

  const handleSave = () =>
    saveMutation.mutate(
      { form, draft, pdfChanged },
      {
        onSuccess: () => {
          forget();
          toast({
            title: draft ? "Draft saved" : "Saved as a draft",
            description: draft ? undefined : "You'll find it under Drafts on the Newsletters page.",
          });
          onClose();
        },
        onError: (err) => {
          setIsAsking(false);
          toast({ variant: "destructive", title: "Couldn't save the draft", description: describeDraftError(err) });
        },
      },
    );

  // An answer that's on its way from AI has already been paid for, so it belongs in the draft.
  useEffect(() => {
    if (!saveWhenRead || ai.isReading) return;
    setSaveWhenRead(false);
    handleSave();
  });

  const handleClose = () => {
    if (isSaving || isUploading) return;
    if (hasChanges) setIsAsking(true);
    else onClose();
  };

  const handleDontSave = () => {
    forget();
    onClose();
  };

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.pdf) {
      toast({ variant: "destructive", title: "Add a PDF first" });
      return;
    }
    if (!form.title || !form.topic) {
      toast({ variant: "destructive", title: "Missing required fields" });
      return;
    }
    try {
      await uploadNewsletter({
        title: form.title,
        topic: form.topic,
        description: form.description,
        pdf: form.pdf,
        themeId: form.themeId ? Number(form.themeId) : null,
        draftId: draft?.id,
      });
    } catch {
      toast({ variant: "destructive", title: "Upload Failed" });
      return;
    }
    forget();
    toast({ title: "Newsletter uploaded successfully" });
    onClose();
    onUploaded?.();
  };

  const savingLabel = saveWhenRead ? "Waiting for AI..." : "Saving...";

  return (
    <>
      <Dialog open onOpenChange={(open) => { if (!open) handleClose(); }}>
        <DialogContent className={cn("max-h-[90vh] overflow-y-auto", step === "preview" && "max-w-7xl")}>
          <DialogHeader>
            <DialogTitle>{draft ? "Edit Draft" : "Upload Newsletter"}</DialogTitle>
            <DialogDescription>
              {draft
                ? "Finish this newsletter and upload it, or save it for later."
                : "Upload a new PDF newsletter to distribute to employees."}
            </DialogDescription>
          </DialogHeader>
          {isLoading ? (
            <p className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              Opening...
            </p>
          ) : step !== "details" ? (
            <div className="space-y-4 pt-2">
              <Steps current={step} />
              <PdfCompressor
                isPreviewing={step === "preview"}
                onPreviewingChange={(isPreviewing) => setStep(isPreviewing ? "preview" : "pdf")}
                onDone={(pdf) => edit({ pdf })}
              />
              {step === "pdf" && (
                <div className="border-t pt-3 text-center">
                  <Button type="button" variant="link" className="text-muted-foreground" onClick={() => setStep("details")}>
                    {form.pdf ? `Keep ${form.pdf.name}` : "Add the PDF later"}
                  </Button>
                </div>
              )}
            </div>
          ) : (
            <form onSubmit={handleUpload} className="space-y-4 pt-2">
              <Steps current={step} />
              {/* What's typed while saving or uploading wouldn't be part of it. */}
              <fieldset disabled={isSaving || isUploading} className="min-w-0 space-y-4">
                {wasRestored && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-secondary/30 p-3">
                    <p className="text-sm text-muted-foreground">We brought back what you hadn't saved last time.</p>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        startOver();
                        setStep(null);
                      }}
                    >
                      {draft ? "Undo changes" : "Start fresh"}
                    </Button>
                  </div>
                )}
                <div className="space-y-2">
                  <p className="text-sm font-medium leading-none">PDF File *</p>
                  <div className="flex flex-wrap items-center gap-3 rounded-md border p-3">
                    <FileText className="h-5 w-5 shrink-0 text-muted-foreground" />
                    <div className="min-w-0 flex-1 text-sm">
                      {form.pdf ? (
                        <>
                          <p className="break-words font-medium">{form.pdf.name}</p>
                          <p className="text-muted-foreground">{formatFileSize(form.pdf.size)}</p>
                        </>
                      ) : (
                        <p className="text-muted-foreground">No PDF yet</p>
                      )}
                    </div>
                    <Button type="button" variant="outline" size="sm" onClick={() => setStep("pdf")}>
                      <FileUp />
                      {form.pdf ? "Change PDF" : "Add PDF"}
                    </Button>
                  </div>
                  {pdfMissing && (
                    <p className="text-sm text-destructive">
                      Couldn't load {draft?.pdfName}. It's still in the draft: close this and try again, or add a PDF.
                    </p>
                  )}
                </div>
                <FillWithAi
                  key={form.pdf ? `${form.pdf.name}-${form.pdf.size}-${form.pdf.lastModified}` : "none"}
                  pdf={form.pdf}
                  details={form}
                  ai={ai}
                />
                <div className="space-y-2">
                  <Label htmlFor="title">Title *</Label>
                  <Input
                    id="title"
                    placeholder="uGSOT Newsletter – Issue 017 | December 2026"
                    value={form.title}
                    onChange={(e) => edit({ title: e.target.value })}
                    required
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="topic">Topic *</Label>
                  <Input id="topic" value={form.topic} onChange={(e) => edit({ topic: e.target.value })} required />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="description">Description</Label>
                  <Textarea
                    id="description"
                    rows={5}
                    value={form.description}
                    onChange={(e) => edit({ description: e.target.value })}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="theme">Email Theme</Label>
                  <Select value={form.themeId} onValueChange={(themeId) => edit({ themeId })}>
                    <SelectTrigger id="theme">
                      <SelectValue placeholder="Use active theme (default)" />
                    </SelectTrigger>
                    <SelectContent>
                      {themesData?.themes.map((theme) => (
                        <SelectItem key={theme.id} value={String(theme.id)}>
                          {theme.name}{theme.isActive ? " (Active)" : ""}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <DialogFooter className="gap-2 sm:space-x-0">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={!hasChanges}
                    onClick={() => (ai.isReading ? setSaveWhenRead(true) : handleSave())}
                  >
                    {isSaving ? <Loader2 className="animate-spin" /> : null}
                    {isSaving ? savingLabel : draft ? "Save draft" : "Save as draft"}
                  </Button>
                  <Button type="submit">
                    {isUploading ? <Loader2 className="animate-spin" /> : null}
                    Upload
                  </Button>
                </DialogFooter>
              </fieldset>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog open={isAsking} onOpenChange={(open) => { if (!isSaving) setIsAsking(open); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{draft ? "Save changes to this draft?" : "Save as a draft?"}</AlertDialogTitle>
            <AlertDialogDescription>
              {draft
                ? "If you don't save, the draft stays as it was before."
                : "You can finish it later from Drafts. If you don't save, everything in this form is lost."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="gap-2 sm:space-x-0">
            <AlertDialogCancel className="mt-0 sm:mr-auto" disabled={isSaving}>Keep editing</AlertDialogCancel>
            <Button variant="outline" disabled={isSaving} onClick={handleDontSave}>Don't save</Button>
            <Button disabled={isSaving} onClick={() => (ai.isReading ? setSaveWhenRead(true) : handleSave())}>
              {isSaving ? <Loader2 className="animate-spin" /> : null}
              {isSaving ? savingLabel : draft ? "Save changes" : "Save as draft"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

const STEPS: { step: Step; label: string }[] = [
  { step: "pdf", label: "Compress" },
  { step: "preview", label: "Preview" },
  { step: "details", label: "Details" },
];

function Steps({ current }: { current: Step }) {
  return (
    <ol className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
      {STEPS.map(({ step, label }, i) => (
        <li
          key={step}
          aria-current={step === current ? "step" : undefined}
          className={cn("flex items-center gap-2", step === current ? "font-medium" : "text-muted-foreground")}
        >
          <span
            className={cn(
              "flex h-6 w-6 items-center justify-center rounded-full border text-xs",
              step === current && "border-primary bg-primary text-primary-foreground",
            )}
          >
            {i + 1}
          </span>
          {label}
        </li>
      ))}
    </ol>
  );
}
