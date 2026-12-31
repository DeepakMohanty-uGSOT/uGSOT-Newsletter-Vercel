import { useState } from "react";
import { Info, Loader2 } from "lucide-react";
import type { Newsletter } from "@/lib/api-client";
import { ApiError } from "@/lib/api-client/custom-fetch";
import { useUpdateNewsletter } from "@/lib/newsletterEditApi";
import { useListThemes } from "@/lib/themeApi";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";

const KEEP_DESIGN = "keep";

interface EditNewsletterDialogProps {
  /** The newsletter being edited; null keeps the dialog closed. */
  newsletter: Newsletter | null;
  onClose: () => void;
}

export function EditNewsletterDialog({ newsletter, onClose }: EditNewsletterDialogProps) {
  return (
    <Dialog open={!!newsletter} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Edit Newsletter</DialogTitle>
          <DialogDescription>Update the details, email theme or PDF of this newsletter.</DialogDescription>
        </DialogHeader>
        {/* Mounted per newsletter, so the fields always start from its saved values. */}
        {newsletter && <EditNewsletterForm key={newsletter.id} newsletter={newsletter} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  );
}

function EditNewsletterForm({ newsletter, onClose }: { newsletter: Newsletter; onClose: () => void }) {
  const { toast } = useToast();
  const updateMutation = useUpdateNewsletter();
  const { data: themesData } = useListThemes();

  const [title, setTitle] = useState(newsletter.title);
  const [topic, setTopic] = useState(newsletter.topic);
  const [description, setDescription] = useState(newsletter.description ?? "");
  const [themeChoice, setThemeChoice] = useState(KEEP_DESIGN);
  const [pdf, setPdf] = useState<File | null>(null);

  const hasChanges =
    title.trim() !== newsletter.title ||
    topic.trim() !== newsletter.topic ||
    description.trim() !== (newsletter.description ?? "") ||
    themeChoice !== KEEP_DESIGN ||
    pdf !== null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !topic.trim()) {
      toast({ variant: "destructive", title: "Title and topic can't be empty" });
      return;
    }

    updateMutation.mutate(
      {
        id: newsletter.id,
        data: {
          title,
          topic,
          description,
          themeId: themeChoice === KEEP_DESIGN ? undefined : Number(themeChoice),
          pdf: pdf ?? undefined,
        },
      },
      {
        onSuccess: () => {
          toast({ title: "Newsletter updated" });
          onClose();
        },
        onError: (err) => {
          const tooLarge = err instanceof ApiError && err.status === 413;
          const serverMessage = err instanceof ApiError ? (err.data as { error?: string } | null)?.error : undefined;
          toast({
            variant: "destructive",
            title: "Failed to update newsletter",
            description: tooLarge ? "This PDF is too large to upload." : serverMessage,
          });
        },
      },
    );
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4 pt-2">
      <div className="space-y-2">
        <Label htmlFor="edit-title">Title *</Label>
        <Input id="edit-title" value={title} onChange={(e) => setTitle(e.target.value)} required />
      </div>
      <div className="space-y-2">
        <Label htmlFor="edit-topic">Topic *</Label>
        <Input id="edit-topic" value={topic} onChange={(e) => setTopic(e.target.value)} required />
      </div>
      <div className="space-y-2">
        <Label htmlFor="edit-description">Description</Label>
        <Textarea
          id="edit-description"
          rows={5}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="edit-theme">Email Theme</Label>
        <Select value={themeChoice} onValueChange={setThemeChoice}>
          <SelectTrigger id="edit-theme">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={KEEP_DESIGN}>Keep current design</SelectItem>
            {themesData?.themes.map((theme) => (
              <SelectItem key={theme.id} value={String(theme.id)}>
                {theme.name}{theme.isActive ? " (Active)" : ""}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-2">
        <Label htmlFor="edit-pdf">Replace PDF</Label>
        <Input
          id="edit-pdf"
          type="file"
          accept=".pdf,application/pdf"
          onChange={(e) => setPdf(e.target.files?.[0] ?? null)}
        />
        <p className="text-xs text-muted-foreground">
          {pdf
            ? "The current PDF will be permanently replaced when you save."
            : "Leave empty to keep the current PDF."}
        </p>
      </div>

      {newsletter.totalSent ? (
        <p className="flex gap-2 rounded-md border bg-secondary/50 p-3 text-xs text-muted-foreground">
          <Info className="h-4 w-4 shrink-0" />
          This newsletter has already been emailed. Changes won't alter emails people have received, only
          future sends.
        </p>
      ) : null}

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
        <Button type="submit" disabled={!hasChanges || updateMutation.isPending}>
          {updateMutation.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
          Save Changes
        </Button>
      </DialogFooter>
    </form>
  );
}
