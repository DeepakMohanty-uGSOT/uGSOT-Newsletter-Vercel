import { useState } from "react";
import { format } from "date-fns";
import { ChevronLeft, FileText, Loader2, Pencil, Trash2 } from "lucide-react";
import { Link, useLocation } from "wouter";
import { AppLayout } from "@/components/layout/AppLayout";
import { NewsletterFormDialog } from "@/components/newsletters/NewsletterFormDialog";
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
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { getGetMeQueryKey, useGetMe } from "@/lib/api-client";
import { describeDraftError, useDeleteDraft, useNewsletterDrafts, type SavedDraft } from "@/lib/newsletterDraftsApi";
import { forgetUnsaved, unsavedSlot } from "@/lib/unsavedNewsletter";

const draftTitle = (draft: SavedDraft) => draft.title || "Untitled newsletter";

export default function NewsletterDrafts() {
  const { toast } = useToast();
  const [, navigate] = useLocation();
  const { data: session } = useGetMe({ query: { queryKey: getGetMeQueryKey() } });
  const { data: drafts, isLoading, error, refetch } = useNewsletterDrafts();
  const deleteMutation = useDeleteDraft();
  const [openDraft, setOpenDraft] = useState<SavedDraft | null>(null);
  const [draftToDelete, setDraftToDelete] = useState<SavedDraft | null>(null);

  const handleDelete = () => {
    if (!draftToDelete) return;
    deleteMutation.mutate(draftToDelete.id, {
      onSuccess: () => {
        if (session) void forgetUnsaved(unsavedSlot(session.email, draftToDelete.id));
        toast({ title: "Draft deleted" });
      },
      onError: (err) =>
        toast({ variant: "destructive", title: "Couldn't delete the draft", description: describeDraftError(err) }),
      onSettled: () => setDraftToDelete(null),
    });
  };

  return (
    <AppLayout>
      <div className="mb-8">
        <Button asChild variant="ghost" className="-ml-4 mb-2 text-muted-foreground hover:text-foreground">
          <Link href="/newsletters">
            <ChevronLeft className="mr-2 h-4 w-4" />
            Back to Newsletters
          </Link>
        </Button>
        <h1 className="text-3xl font-bold tracking-tight">Drafts</h1>
        <p className="text-muted-foreground mt-1">Newsletters that were started but not uploaded yet.</p>
      </div>

      <Card>
        <CardContent className="p-0">
          {isLoading ? (
            <div className="space-y-4 p-6">
              {Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-6 w-full" />)}
            </div>
          ) : !drafts ? (
            <div className="flex flex-col items-center gap-3 px-6 py-16 text-center">
              <p className="font-medium">Couldn't load your drafts</p>
              <p className="text-sm text-muted-foreground">{describeDraftError(error)}</p>
              <Button variant="outline" onClick={() => refetch()}>Try again</Button>
            </div>
          ) : drafts.length === 0 ? (
            <div className="flex flex-col items-center gap-2 px-6 py-16 text-center">
              <FileText className="h-8 w-8 text-muted-foreground" />
              <p className="font-medium">No drafts</p>
              <p className="text-sm text-muted-foreground">
                Close a newsletter before uploading it and choose "Save as draft". It will show up here.
              </p>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-6">Title</TableHead>
                  <TableHead>Topic</TableHead>
                  <TableHead>PDF</TableHead>
                  <TableHead>Last saved</TableHead>
                  <TableHead className="text-right pr-6">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {drafts.map((draft) => (
                  <TableRow key={draft.id}>
                    <TableCell className="pl-6 font-medium">
                      <button
                        type="button"
                        className="text-left text-primary hover:underline"
                        onClick={() => setOpenDraft(draft)}
                      >
                        {draftTitle(draft)}
                      </button>
                    </TableCell>
                    <TableCell>{draft.topic || <span className="text-muted-foreground">No topic yet</span>}</TableCell>
                    <TableCell className="max-w-[220px] break-words">
                      {draft.pdfName ?? <span className="text-muted-foreground">No PDF yet</span>}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      {format(new Date(draft.updatedAt), "MMM d, yyyy, h:mm a")}
                      {draft.updatedByAdminEmail && (
                        <div className="text-xs text-muted-foreground">by {draft.updatedByAdminEmail}</div>
                      )}
                    </TableCell>
                    <TableCell className="pr-6">
                      <div className="flex items-center justify-end gap-2">
                        <Button variant="outline" size="sm" onClick={() => setOpenDraft(draft)}>
                          <Pencil />
                          Continue
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="text-destructive hover:text-destructive hover:bg-destructive/10"
                          aria-label={`Delete ${draftTitle(draft)}`}
                          title="Delete draft"
                          onClick={() => setDraftToDelete(draft)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {openDraft && session && (
        <NewsletterFormDialog
          adminEmail={session.email}
          draft={openDraft}
          onClose={() => setOpenDraft(null)}
          onUploaded={() => navigate("/newsletters")}
        />
      )}

      <AlertDialog open={!!draftToDelete} onOpenChange={(open) => { if (!open) setDraftToDelete(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this draft?</AlertDialogTitle>
            <AlertDialogDescription>
              "{draftToDelete && draftTitle(draftToDelete)}" and its PDF will be permanently deleted.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteMutation.isPending}>Cancel</AlertDialogCancel>
            <Button variant="destructive" disabled={deleteMutation.isPending} onClick={handleDelete}>
              {deleteMutation.isPending ? <Loader2 className="animate-spin" /> : null}
              Delete
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AppLayout>
  );
}
