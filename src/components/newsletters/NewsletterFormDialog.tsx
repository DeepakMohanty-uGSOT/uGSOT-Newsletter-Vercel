import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { FillWithAi } from "@/components/newsletters/FillWithAi";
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
import { useListThemes } from "@/lib/themeApi";
import { unsavedSlot, type NewsletterForm } from "@/lib/unsavedNewsletter";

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
  const edit = (changes: Partial<NewsletterForm>) => setForm((current) => ({ ...current, ...changes }));
  const ai = useAiFill({
    pdf: form.pdf,
    details: form,
    onFill: (update) => setForm((current) => (current.pdf === form.pdf ? { ...current, ...update(current) } : current)),
  });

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
    if (!form.title || !form.topic || !form.pdf) {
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

  // A page can't type a file name into the browser's file box, but it can hand
  // it the file itself: a PDF that was chosen earlier.
  const showPdf = (input: HTMLInputElement | null) => {
    if (!input || (input.files?.[0] ?? null) === form.pdf) return;
    const files = new DataTransfer();
    if (form.pdf) files.items.add(form.pdf);
    input.files = files.files;
  };

  const savingLabel = saveWhenRead ? "Waiting for AI..." : "Saving...";

  return (
    <>
      <Dialog open onOpenChange={(open) => { if (!open) handleClose(); }}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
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
          ) : (
            <form onSubmit={handleUpload} className="pt-4">
              {/* What's typed while saving or uploading wouldn't be part of it. */}
              <fieldset disabled={isSaving || isUploading} className="min-w-0 space-y-4">
                {wasRestored && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-secondary/30 p-3">
                    <p className="text-sm text-muted-foreground">We brought back what you hadn't saved last time.</p>
                    <Button type="button" variant="outline" size="sm" onClick={startOver}>
                      {draft ? "Undo changes" : "Start fresh"}
                    </Button>
                  </div>
                )}
                <div className="space-y-2">
                  <Label htmlFor="pdf">PDF File *</Label>
                  <Input
                    id="pdf"
                    ref={showPdf}
                    type="file"
                    accept=".pdf"
                    onChange={(e) => {
                      const chosen = e.target.files?.[0];
                      // Cancelling the file window keeps the PDF that was there.
                      if (chosen) edit({ pdf: chosen });
                      else showPdf(e.target);
                    }}
                    required
                  />
                  {pdfMissing && (
                    <p className="text-sm text-destructive">
                      Couldn't load {draft?.pdfName}. It's still in the draft: close this and try again, or choose a PDF.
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
