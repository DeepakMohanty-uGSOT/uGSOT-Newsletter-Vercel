import { useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import {
  useListNewsletters,
  useDeleteNewsletter,
  useSendNewsletter,
  useListEmployees,
  useGetMe,
  getGetMeQueryKey,
  getListEmployeesQueryKey,
  getListNewslettersQueryKey,
  listEmailLogs,
  type Newsletter,
} from "@/lib/api-client";
import { AppLayout } from "@/components/layout/AppLayout";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { useQueryClient } from "@tanstack/react-query";
import { Trash2, Send, Download, Plus, Loader2, RotateCcw, Search, Users, History, Undo2, CalendarClock, X, FileText, Pencil, AlertTriangle } from "lucide-react";
import { format } from "date-fns";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { EditNewsletterDialog } from "@/components/newsletters/EditNewsletterDialog";
import { FillWithAi } from "@/components/newsletters/FillWithAi";
import { PdfViewerDialog } from "@/components/newsletters/PdfViewerDialog";
import { newsletterPdfUrl } from "@/lib/newsletterEditApi";
import { useAiFill } from "@/hooks/use-ai-fill";
import { useNewsletterDraft } from "@/hooks/use-newsletter-draft";
import { useUploadNewsletter } from "@/hooks/use-upload";
import { EMPTY_DRAFT, type NewsletterDraft } from "@/lib/newsletterDraft";
import { useListThemes } from "@/lib/themeApi";
import { useListDeletedNewsletters, useRestoreNewsletter, usePermanentlyDeleteNewsletter, getListDeletedNewslettersQueryKey } from "@/lib/newsletterTrashApi";
import {
  useListScheduledNewsletters,
  useScheduleNewsletter,
  useCancelScheduledNewsletter,
  getListScheduledNewslettersQueryKey,
  type ScheduledNewsletter,
} from "@/lib/newsletterScheduleApi";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

async function fetchAllFailedEmails(newsletterId: number): Promise<string[]> {
  const emails = new Set<string>();
  let page = 1;
  // Loop until every page of failed logs for this newsletter has been collected.
  while (true) {
    const res = await listEmailLogs({ newsletterId, status: "failed", page, pageSize: 100 });
    res.logs.forEach((log) => emails.add(log.employeeEmail));
    if (res.logs.length === 0 || page * res.pageSize >= res.total) break;
    page++;
  }
  return Array.from(emails);
}

export default function Newsletters() {
  const [page, setPage] = useState(1);
  const { toast } = useToast();
  const queryClient = useQueryClient();
  
  const { data, isLoading } = useListNewsletters(
    { page, pageSize: 10 },
    { query: { queryKey: getListNewslettersQueryKey({ page, pageSize: 10 }) } }
  );

  const deleteMutation = useDeleteNewsletter();
  const sendMutation = useSendNewsletter();
  const { uploadNewsletter, isUploading } = useUploadNewsletter();

  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [newsletterToDelete, setNewsletterToDelete] = useState<number | null>(null);

  const [newsletterToEdit, setNewsletterToEdit] = useState<Newsletter | null>(null);
  const [newsletterToView, setNewsletterToView] = useState<Newsletter | null>(null);

  const [trashOpen, setTrashOpen] = useState(false);
  const [trashPage, setTrashPage] = useState(1);
  const { data: trashData, isLoading: isTrashLoading } = useListDeletedNewsletters(trashPage, trashOpen);
  const restoreMutation = useRestoreNewsletter();
  const permanentDeleteMutation = usePermanentlyDeleteNewsletter();
  const [restoringId, setRestoringId] = useState<number | null>(null);
  const [permanentDeleteTarget, setPermanentDeleteTarget] = useState<number | null>(null);

  const [sendConfirmOpen, setSendConfirmOpen] = useState(false);
  const [newsletterToSend, setNewsletterToSend] = useState<number | null>(null);
  const [sendMode, setSendMode] = useState<"all" | "selected">("all");
  const [selectedEmails, setSelectedEmails] = useState<Set<string>>(new Set());
  const [employeeSearch, setEmployeeSearch] = useState("");
  const [employeePage, setEmployeePage] = useState(1);
  const [includeAlreadySent, setIncludeAlreadySent] = useState(false);
  const [isPreparingRetry, setIsPreparingRetry] = useState<number | null>(null);
  const sendTarget = data?.newsletters.find((nl) => nl.id === newsletterToSend);

  // "Send now" vs "Schedule for later" -- shares the same dialog and
  // recipient-selection UI as the immediate send, since who to send to is
  // the same question either way.
  const [sendTiming, setSendTiming] = useState<"now" | "schedule">("now");
  // Separate date + time fields rather than one combined <input
  // type="datetime-local">: that single field renders as a set of
  // click-to-select segments (month/day/year/hour/minute) with no visible
  // calendar by default in most browsers, which reads as "broken" to
  // anyone who doesn't already know you have to type digits into it. The
  // date uses a native <input type="date"> (reliable, real calendar
  // popup). The time uses three plain dropdowns (hour/minute/AM-PM)
  // instead of <input type="time"> -- that native control turned out to
  // be unreliable/unclickable on at least one browser+OS combo we tested
  // on, and a dropdown built from this app's own Select component can't
  // have that problem since it's not relying on OS/browser picker UI.
  const [scheduleDate, setScheduleDate] = useState("");
  const [scheduleHour, setScheduleHour] = useState(""); // "1".."12"
  const [scheduleMinute, setScheduleMinute] = useState(""); // "00", "05", ... "55"
  const [schedulePeriod, setSchedulePeriod] = useState<"AM" | "PM">("AM");
  const scheduleMutation = useScheduleNewsletter();

  const [scheduledOpen, setScheduledOpen] = useState(false);
  const [scheduledPage, setScheduledPage] = useState(1);
  // Kept enabled regardless of dialog state so the main table can show a
  // "Scheduled for ..." badge on each row without the user having to open
  // the Scheduled dialog first.
  const { data: scheduledData, isLoading: isScheduledLoading } = useListScheduledNewsletters(scheduledPage, true);
  const cancelScheduleMutation = useCancelScheduledNewsletter();
  const [cancellingScheduleId, setCancellingScheduleId] = useState<number | null>(null);

  const scheduledById = useMemo(() => {
    const map = new Map<number, ScheduledNewsletter>();
    (scheduledData?.newsletters ?? []).forEach((nl) => map.set(nl.id, nl));
    return map;
  }, [scheduledData]);

  const employeeParams = { search: employeeSearch || undefined, page: employeePage, pageSize: 20 };
  const { data: employeesData, isLoading: employeesLoading } = useListEmployees(
    employeeParams,
    { query: { queryKey: getListEmployeesQueryKey(employeeParams), enabled: sendConfirmOpen && sendMode === "selected" } }
  );

  const [uploadOpen, setUploadOpen] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const { data: themesData } = useListThemes();
  const { data: session } = useGetMe({ query: { queryKey: getGetMeQueryKey() } });
  const { draft, setDraft, hasDraft } = useNewsletterDraft(session?.email);
  const editDraft = (changes: Partial<NewsletterDraft>) => setDraft((current) => ({ ...current, ...changes }));
  const aiFill = useAiFill({
    pdf: draft.pdf,
    details: draft,
    onFill: (update) =>
      setDraft((current) => (current.pdf === draft.pdf ? { ...current, ...update(current) } : current)),
  });

  // Support deep-linking straight into the "New Newsletter" dialog, e.g.
  // from a dashboard quick action (/newsletters?new=1).
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("new") === "1") {
      setUploadOpen(true);
    }
  }, []);

  const confirmDelete = (id: number) => {
    setNewsletterToDelete(id);
    setDeleteConfirmOpen(true);
  };

  const resetSendDialog = () => {
    setNewsletterToSend(null);
    setSendMode("all");
    setSelectedEmails(new Set());
    setIncludeAlreadySent(false);
    setEmployeeSearch("");
    setEmployeePage(1);
    setSendTiming("now");
    setScheduleDate("");
    setScheduleHour("");
    setScheduleMinute("");
    setSchedulePeriod("AM");
  };

  // Earliest date the picker will accept -- a minute from now, matching
  // the minute of slack the backend allows. Built from local getters (not
  // toISOString, which is UTC) since this is what a native
  // <input type="date"> compares against in the user's own timezone.
  const pad2 = (n: number) => String(n).padStart(2, "0");
  const minScheduleMoment = new Date(Date.now() + 60_000);
  const minScheduleDate = `${minScheduleMoment.getFullYear()}-${pad2(minScheduleMoment.getMonth() + 1)}-${pad2(minScheduleMoment.getDate())}`;

  // Hour/minute/AM-PM -> 24-hour "HH:mm", or null if the hour/minute
  // typed in aren't both valid. Hour and minute are free-typed numbers
  // (not a fixed list) so any exact minute can be picked, not just 5-min
  // steps.
  const scheduleTime24 = (): string | null => {
    const hourNum = parseInt(scheduleHour, 10);
    const minuteNum = parseInt(scheduleMinute, 10);
    if (!scheduleHour || isNaN(hourNum) || hourNum < 1 || hourNum > 12) return null;
    if (!scheduleMinute || isNaN(minuteNum) || minuteNum < 0 || minuteNum > 59) return null;
    let hour = hourNum % 12;
    if (schedulePeriod === "PM") hour += 12;
    return `${pad2(hour)}:${pad2(minuteNum)}`;
  };

  const toggleEmployee = (email: string, checked: boolean) => {
    setSelectedEmails((prev) => {
      const next = new Set(prev);
      if (checked) next.add(email);
      else next.delete(email);
      return next;
    });
  };

  const selectAllOnPage = () => {
    if (!employeesData?.employees) return;
    setSelectedEmails((prev) => {
      const next = new Set(prev);
      employeesData.employees.forEach((emp) => next.add(emp.employeeEmail));
      return next;
    });
  };

  const handleRestore = async (id: number) => {
    setRestoringId(id);
    try {
      const { scheduleCancelled } = await restoreMutation.mutateAsync(id);
      toast({
        title: "Newsletter restored",
        description: scheduleCancelled ? "Its scheduled send was cancelled. Schedule it again if you still need it." : undefined,
      });
      queryClient.invalidateQueries({ queryKey: getListNewslettersQueryKey() });
      queryClient.invalidateQueries({ queryKey: getListDeletedNewslettersQueryKey(trashPage) });
    } catch (err: any) {
      toast({ variant: "destructive", title: "Failed to restore newsletter", description: err?.message });
    } finally {
      setRestoringId(null);
    }
  };

  const handlePermanentDelete = async () => {
    if (!permanentDeleteTarget) return;
    try {
      await permanentDeleteMutation.mutateAsync(permanentDeleteTarget);
      toast({ title: "Newsletter permanently deleted" });
      queryClient.invalidateQueries({ queryKey: getListDeletedNewslettersQueryKey(trashPage) });
      setPermanentDeleteTarget(null);
    } catch (err: any) {
      toast({ variant: "destructive", title: "Failed to permanently delete newsletter", description: err?.message });
    }
  };

  const handleDelete = () => {
    if (!newsletterToDelete) return;
    
    deleteMutation.mutate({ id: newsletterToDelete }, {
      onSuccess: () => {
        toast({ title: "Moved to Recently Deleted", description: "You can restore it within 30 days." });
        setDeleteConfirmOpen(false);
        setNewsletterToDelete(null);
        queryClient.invalidateQueries({ queryKey: getListNewslettersQueryKey() });
        queryClient.invalidateQueries({ queryKey: getListScheduledNewslettersQueryKey(scheduledPage) });
      },
      onError: () => {
        toast({
          variant: "destructive",
          title: "Failed to delete newsletter",
        });
      }
    });
  };

  const confirmSend = (id: number) => {
    resetSendDialog();
    setNewsletterToSend(id);
    setSendConfirmOpen(true);
  };

  const handleRetryFailed = async (id: number) => {
    setIsPreparingRetry(id);
    try {
      const emails = await fetchAllFailedEmails(id);
      if (emails.length === 0) {
        toast({ title: "No failed recipients to retry" });
        return;
      }
      resetSendDialog();
      setNewsletterToSend(id);
      setSendMode("selected");
      setSelectedEmails(new Set(emails));
      setSendConfirmOpen(true);
    } catch {
      toast({ variant: "destructive", title: "Failed to load failed recipients" });
    } finally {
      setIsPreparingRetry(null);
    }
  };

  const handleSend = () => {
    if (!newsletterToSend) return;
    if (sendMode === "selected" && selectedEmails.size === 0) return;

    const emails = sendMode === "selected" ? Array.from(selectedEmails) : undefined;

    if (sendTiming === "schedule") {
      const time24 = scheduleTime24();
      if (!scheduleDate || !time24) {
        toast({ variant: "destructive", title: "Pick a date, and an hour and minute" });
        return;
      }
      // Parsed as local time (no "Z"/offset suffix), matching what the
      // date/time pickers show the user.
      const scheduledAt = new Date(`${scheduleDate}T${time24}:00`);
      if (isNaN(scheduledAt.getTime()) || scheduledAt.getTime() < Date.now()) {
        toast({ variant: "destructive", title: "Pick a date and time in the future" });
        return;
      }

      scheduleMutation.mutate(
        { id: newsletterToSend, data: { scheduledAt: scheduledAt.toISOString(), emails } },
        {
          onSuccess: () => {
            toast({
              title: "Newsletter scheduled",
              description: `Will send on ${format(scheduledAt, "MMM d, yyyy 'at' HH:mm")}.`,
            });
            setSendConfirmOpen(false);
            resetSendDialog();
            queryClient.invalidateQueries({ queryKey: getListScheduledNewslettersQueryKey(scheduledPage) });
            queryClient.invalidateQueries({ queryKey: getListNewslettersQueryKey() });
          },
          onError: () => {
            toast({ variant: "destructive", title: "Failed to schedule newsletter" });
          },
        }
      );
      return;
    }

    sendMutation.mutate({ id: newsletterToSend, data: { emails, includeAlreadySent } }, {
      onSuccess: (result) => {
        if (result.total === 0 && result.skipped > 0) {
          toast({
            title: "No emails sent",
            description: `Everyone you chose already received this newsletter (${result.skipped} skipped).`,
          });
        } else {
          toast({
            title: "Newsletter sent",
            description: `Sent: ${result.sent}, Failed: ${result.failed}${result.skipped ? `, Skipped: ${result.skipped} (already received it)` : ""}`,
          });
        }
        setSendConfirmOpen(false);
        resetSendDialog();
        queryClient.invalidateQueries({ queryKey: getListNewslettersQueryKey() });
      },
      onError: () => {
        toast({
          variant: "destructive",
          title: "Failed to send newsletter",
        });
        setSendConfirmOpen(false);
      }
    });
  };

  const handleCancelSchedule = async (id: number) => {
    setCancellingScheduleId(id);
    try {
      await cancelScheduleMutation.mutateAsync(id);
      toast({ title: "Scheduled send cancelled" });
      queryClient.invalidateQueries({ queryKey: getListScheduledNewslettersQueryKey(scheduledPage) });
      queryClient.invalidateQueries({ queryKey: getListNewslettersQueryKey() });
    } catch (err: any) {
      toast({ variant: "destructive", title: "Failed to cancel scheduled send", description: err?.message });
    } finally {
      setCancellingScheduleId(null);
    }
  };

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.title || !draft.topic || !draft.pdf) {
      toast({
        variant: "destructive",
        title: "Missing required fields",
      });
      return;
    }

    try {
      await uploadNewsletter({
        title: draft.title,
        topic: draft.topic,
        description: draft.description,
        pdf: draft.pdf,
        themeId: draft.themeId ? Number(draft.themeId) : null,
      });
      
      toast({ title: "Newsletter uploaded successfully" });
      setUploadOpen(false);
      setDraft(EMPTY_DRAFT);
    } catch (error) {
      toast({
        variant: "destructive",
        title: "Upload Failed",
      });
    }
  };

  const handleUploadOpenChange = (open: boolean) => {
    setUploadOpen(open);
    setConfirmDiscard(false);
    if (!open && hasDraft) {
      toast({ title: "Saved as a draft", description: "You can carry on with it any time." });
    }
  };

  const handleDiscardDraft = () => {
    setDraft(EMPTY_DRAFT);
    setUploadOpen(false);
    setConfirmDiscard(false);
    toast({ title: "Draft discarded" });
  };

  // A page can't type a file name into the browser's file box, but it can hand
  // it the file itself: the draft's PDF when the form opens again.
  const showDraftPdf = (input: HTMLInputElement | null) => {
    if (!input || (input.files?.[0] ?? null) === draft.pdf) return;
    const files = new DataTransfer();
    if (draft.pdf) files.items.add(draft.pdf);
    input.files = files.files;
  };

  return (
    <AppLayout>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between mb-8 gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Newsletters</h1>
          <p className="text-muted-foreground mt-1">Manage and distribute corporate newsletters.</p>
        </div>

        <div className="flex gap-2">
          <Button variant="outline" onClick={() => setScheduledOpen(true)}>
            <CalendarClock className="mr-2 h-4 w-4" />
            Scheduled
            {scheduledData && scheduledData.total > 0 ? (
              <span className="ml-2 bg-primary text-primary-foreground rounded-full px-1.5 py-0.5 text-xs leading-none">
                {scheduledData.total}
              </span>
            ) : null}
          </Button>

          <Button variant="outline" onClick={() => setTrashOpen(true)}>
            <History className="mr-2 h-4 w-4" />
            Recently Deleted
          </Button>

        <Dialog open={uploadOpen} onOpenChange={handleUploadOpenChange}>
          <DialogTrigger asChild>
            <Button>
              <Plus className="mr-2 h-4 w-4" />
              New Newsletter
            </Button>
          </DialogTrigger>
          <DialogContent className="max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>Upload Newsletter</DialogTitle>
              <DialogDescription>
                Upload a new PDF newsletter to distribute to employees.
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={handleUploadSubmit} className="space-y-4 pt-4">
              <div className="space-y-2">
                <Label htmlFor="pdf">PDF File *</Label>
                <Input 
                  id="pdf" 
                  ref={showDraftPdf}
                  type="file" 
                  accept=".pdf" 
                  onChange={(e) => editDraft({ pdf: e.target.files?.[0] ?? null })} 
                  required 
                />
              </div>
              <FillWithAi
                key={draft.pdf ? `${draft.pdf.name}-${draft.pdf.size}-${draft.pdf.lastModified}` : "none"}
                pdf={draft.pdf}
                details={draft}
                ai={aiFill}
              />
              <div className="space-y-2">
                <Label htmlFor="title">Title *</Label>
                <Input 
                  id="title" 
                  placeholder="uGSOT Newsletter – Issue 017 | December 2026"
                  value={draft.title} 
                  onChange={(e) => editDraft({ title: e.target.value })} 
                  required 
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="topic">Topic *</Label>
                <Input 
                  id="topic" 
                  value={draft.topic} 
                  onChange={(e) => editDraft({ topic: e.target.value })} 
                  required 
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="description">Description</Label>
                <Textarea 
                  id="description" 
                  rows={5}
                  value={draft.description} 
                  onChange={(e) => editDraft({ description: e.target.value })} 
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="theme">Email Theme</Label>
                <Select value={draft.themeId} onValueChange={(themeId) => editDraft({ themeId })}>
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
              <DialogFooter className="items-center gap-2 sm:space-x-0">
                {confirmDiscard ? (
                  <div className="flex flex-wrap items-center gap-2 sm:mr-auto">
                    <span className="text-sm">Discard this draft?</span>
                    <Button type="button" size="sm" variant="destructive" onClick={handleDiscardDraft}>Discard</Button>
                    <Button type="button" size="sm" variant="ghost" onClick={() => setConfirmDiscard(false)}>Keep</Button>
                  </div>
                ) : hasDraft ? (
                  <Button
                    type="button"
                    variant="ghost"
                    className="text-muted-foreground sm:mr-auto"
                    disabled={isUploading}
                    onClick={() => setConfirmDiscard(true)}
                  >
                    Discard draft
                  </Button>
                ) : null}
                <Button type="submit" disabled={isUploading}>
                  {isUploading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                  Upload
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
        </div>
      </div>

      {hasDraft && !uploadOpen && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-md border bg-secondary/30 p-3">
          <div className="min-w-0 text-sm">
            <p className="break-words font-medium">Draft: {draft.title.trim() || draft.pdf?.name || "Untitled newsletter"}</p>
            <p className="text-muted-foreground">
              {aiFill.isReading ? "AI is still reading the PDF." : "Not uploaded yet. Saved in this browser only."}
            </p>
          </div>
          <Button variant="outline" size="sm" onClick={() => setUploadOpen(true)}>
            <Pencil />
            Continue
          </Button>
        </div>
      )}

      <Card>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-6">Title</TableHead>
                <TableHead>Topic</TableHead>
                <TableHead>Uploaded</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right pr-6">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                Array.from({ length: 5 }).map((_, i) => (
                  <TableRow key={i}>
                    <TableCell className="pl-6"><Skeleton className="h-4 w-[200px]" /></TableCell>
                    <TableCell><Skeleton className="h-4 w-[100px]" /></TableCell>
                    <TableCell><Skeleton className="h-4 w-[100px]" /></TableCell>
                    <TableCell><Skeleton className="h-4 w-[120px]" /></TableCell>
                    <TableCell className="text-right pr-6"><Skeleton className="h-8 w-24 inline-block" /></TableCell>
                  </TableRow>
                ))
              ) : !data?.newsletters?.length ? (
                <TableRow>
                  <TableCell colSpan={5} className="h-24 text-center text-muted-foreground">
                    No newsletters found.
                  </TableCell>
                </TableRow>
              ) : (
                data.newsletters.map((newsletter) => (
                  <TableRow key={newsletter.id}>
                    <TableCell className="pl-6 font-medium">
                      <Link href={`/newsletters/${newsletter.id}`} className="hover:underline text-primary">
                        {newsletter.title}
                      </Link>
                    </TableCell>
                    <TableCell>
                      <span className="bg-secondary px-2 py-1 rounded-md text-xs font-medium">
                        {newsletter.topic}
                      </span>
                    </TableCell>
                    <TableCell>{format(new Date(newsletter.uploadedAt), "MMM d, yyyy")}</TableCell>
                    <TableCell>
                      <div className="text-sm">
                        {newsletter.totalSent ? (
                          <span className="text-foreground font-medium">{newsletter.totalSent} Sent</span>
                        ) : (
                          <span className="text-muted-foreground">Not sent yet</span>
                        )}
                        {newsletter.totalFailed ? (
                          <span className="text-destructive ml-2 font-medium">({newsletter.totalFailed} Failed)</span>
                        ) : null}
                        {newsletter.trackedPeople ? (
                          <div className="text-xs text-muted-foreground">
                            {newsletter.openedPeople ?? 0} of {newsletter.trackedPeople} opened
                          </div>
                        ) : null}
                      </div>
                    </TableCell>
                    <TableCell className="text-right pr-6">
                      <div className="flex items-center justify-end gap-2">
                        {scheduledById.has(newsletter.id) ? (
                          <div className="flex items-center gap-1.5 bg-secondary rounded-md px-2 py-1 text-xs">
                            <CalendarClock className="h-3.5 w-3.5 text-muted-foreground" />
                            <span>
                              Scheduled {format(new Date(scheduledById.get(newsletter.id)!.scheduledAt), "MMM d, HH:mm")}
                            </span>
                            <button
                              type="button"
                              className="text-muted-foreground hover:text-destructive"
                              title="Cancel scheduled send"
                              onClick={() => handleCancelSchedule(newsletter.id)}
                              disabled={cancellingScheduleId === newsletter.id}
                            >
                              {cancellingScheduleId === newsletter.id ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <X className="h-3.5 w-3.5" />
                              )}
                            </button>
                          </div>
                        ) : null}
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => confirmSend(newsletter.id)}
                          disabled={sendMutation.isPending && newsletterToSend === newsletter.id}
                        >
                          {sendMutation.isPending && newsletterToSend === newsletter.id ? (
                            <Loader2 className="h-4 w-4 animate-spin mr-2" />
                          ) : (
                            <Send className="h-4 w-4 mr-2" />
                          )}
                          Send
                        </Button>
                        {newsletter.totalFailed ? (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => handleRetryFailed(newsletter.id)}
                            disabled={isPreparingRetry === newsletter.id}
                            title="Retry failed recipients"
                          >
                            {isPreparingRetry === newsletter.id ? (
                              <Loader2 className="h-4 w-4 animate-spin mr-2" />
                            ) : (
                              <RotateCcw className="h-4 w-4 mr-2" />
                            )}
                            Retry Failed
                          </Button>
                        ) : null}
                        <Button
                          variant="ghost"
                          size="icon"
                          title="View PDF"
                          aria-label="View PDF"
                          onClick={() => setNewsletterToView(newsletter)}
                        >
                          <FileText className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          title="Edit"
                          aria-label="Edit"
                          onClick={() => setNewsletterToEdit(newsletter)}
                        >
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          asChild
                        >
                          <a
                            href={newsletterPdfUrl(newsletter.id, { download: true })}
                            title="Download PDF"
                            aria-label="Download PDF"
                          >
                            <Download className="h-4 w-4" />
                          </a>
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                          onClick={() => confirmDelete(newsletter.id)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
          
          {data && data.total > 0 && (
            <div className="flex items-center justify-between p-4 border-t">
              <div className="text-sm text-muted-foreground">
                Showing {((page - 1) * data.pageSize) + 1} to {Math.min(page * data.pageSize, data.total)} of {data.total} newsletters
              </div>
              <div className="flex items-center space-x-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setPage(p => Math.max(1, p - 1))}
                  disabled={page === 1}
                >
                  Previous
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setPage(p => p + 1)}
                  disabled={page * data.pageSize >= data.total}
                >
                  Next
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <EditNewsletterDialog newsletter={newsletterToEdit} onClose={() => setNewsletterToEdit(null)} />
      <PdfViewerDialog newsletter={newsletterToView} onClose={() => setNewsletterToView(null)} />

      <Dialog open={deleteConfirmOpen} onOpenChange={setDeleteConfirmOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete Newsletter</DialogTitle>
            <DialogDescription>
              This moves the newsletter to Recently Deleted, where it can be restored within 30 days before it's permanently removed.
              {newsletterToDelete !== null && scheduledById.has(newsletterToDelete) ? " Its scheduled send won't go out." : ""}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteConfirmOpen(false)}>Cancel</Button>
            <Button variant="destructive" onClick={handleDelete} disabled={deleteMutation.isPending}>
              {deleteMutation.isPending ? "Deleting..." : "Delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={trashOpen} onOpenChange={(open) => { setTrashOpen(open); if (!open) setTrashPage(1); }}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Recently Deleted</DialogTitle>
            <DialogDescription>
              Newsletters deleted within the last 30 days. Restore them, or permanently delete them right away.
            </DialogDescription>
          </DialogHeader>

          <div className="border rounded-md max-h-96 overflow-y-auto divide-y">
            {isTrashLoading ? (
              <div className="p-4 text-sm text-muted-foreground">Loading...</div>
            ) : !trashData?.newsletters?.length ? (
              <div className="p-8 text-sm text-muted-foreground text-center">Nothing in the trash.</div>
            ) : (
              trashData.newsletters.map((nl) => {
                const daysLeft = Math.max(
                  0,
                  30 - Math.floor((Date.now() - new Date(nl.deletedAt).getTime()) / (24 * 60 * 60 * 1000))
                );
                return (
                  <div key={nl.id} className="flex items-center justify-between gap-3 px-4 py-3">
                    <div className="min-w-0">
                      <div className="font-medium truncate">{nl.title}</div>
                      <div className="text-xs text-muted-foreground truncate">
                        Deleted {format(new Date(nl.deletedAt), "MMM d, yyyy HH:mm")}
                        {nl.deletedByAdminEmail ? ` by ${nl.deletedByAdminEmail}` : ""}
                        {" · "}
                        {daysLeft > 0 ? `${daysLeft} day${daysLeft === 1 ? "" : "s"} left` : "purging soon"}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => handleRestore(nl.id)}
                        disabled={restoringId === nl.id}
                      >
                        {restoringId === nl.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
                        ) : (
                          <Undo2 className="h-3.5 w-3.5 mr-1.5" />
                        )}
                        Restore
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                        onClick={() => setPermanentDeleteTarget(nl.id)}
                      >
                        <Trash2 className="h-3.5 w-3.5 mr-1.5" />
                        Delete Forever
                      </Button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {trashData && trashData.total > trashData.pageSize && (
            <div className="flex items-center justify-between pt-2">
              <Button
                variant="outline"
                size="sm"
                disabled={trashPage === 1}
                onClick={() => setTrashPage((p) => Math.max(1, p - 1))}
              >
                Previous
              </Button>
              <span className="text-xs text-muted-foreground">
                Page {trashPage} of {Math.ceil(trashData.total / trashData.pageSize)}
              </span>
              <Button
                variant="outline"
                size="sm"
                disabled={trashPage * trashData.pageSize >= trashData.total}
                onClick={() => setTrashPage((p) => p + 1)}
              >
                Next
              </Button>
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => setTrashOpen(false)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!permanentDeleteTarget} onOpenChange={(open) => { if (!open) setPermanentDeleteTarget(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete Forever</DialogTitle>
            <DialogDescription>
              This permanently deletes this newsletter and its PDF. This cannot be undone. Email Logs will still show who it was sent to.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPermanentDeleteTarget(null)}>Cancel</Button>
            <Button variant="destructive" onClick={handlePermanentDelete} disabled={permanentDeleteMutation.isPending}>
              {permanentDeleteMutation.isPending ? "Deleting..." : "Delete Forever"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={sendConfirmOpen}
        onOpenChange={(open) => {
          setSendConfirmOpen(open);
          if (!open) resetSendDialog();
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Send Newsletter</DialogTitle>
            <DialogDescription>
              Choose who should receive this newsletter, and whether to send it now or schedule it for later.
            </DialogDescription>
          </DialogHeader>

          {sendTarget?.totalSent ? (
            <div className="space-y-2.5 rounded-md border border-primary/40 bg-primary/10 p-3 text-sm">
              <p className="flex gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                <span>
                  <span className="font-medium">This newsletter was already sent</span>
                  {sendTarget.lastSentAt ? ` on ${format(new Date(sendTarget.lastSentAt), "MMM d, yyyy")}` : ""}
                  {` (${sendTarget.totalSent} email${sendTarget.totalSent === 1 ? "" : "s"}). `}
                  {includeAlreadySent && sendTiming === "now"
                    ? "People who received it will get it again."
                    : "People who received it will be skipped."}
                </span>
              </p>
              {sendTiming === "now" && (
                <label className="flex cursor-pointer items-center gap-2 pl-6">
                  <Checkbox
                    checked={includeAlreadySent}
                    onCheckedChange={(checked) => setIncludeAlreadySent(!!checked)}
                  />
                  Send it to them again
                </label>
              )}
            </div>
          ) : null}

          <Tabs value={sendTiming} onValueChange={(v) => setSendTiming(v as "now" | "schedule")}>
            <TabsList className="grid w-full grid-cols-2">
              <TabsTrigger value="now">Send Now</TabsTrigger>
              <TabsTrigger value="schedule">Schedule for Later</TabsTrigger>
            </TabsList>
            <TabsContent value="schedule" className="pt-3 space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="scheduleDate">Date</Label>
                <Input
                  id="scheduleDate"
                  type="date"
                  min={minScheduleDate}
                  value={scheduleDate}
                  onChange={(e) => setScheduleDate(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Time</Label>
                <div className="grid grid-cols-3 gap-2">
                  <Input
                    aria-label="Hour"
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={12}
                    placeholder="HH"
                    value={scheduleHour}
                    onChange={(e) => setScheduleHour(e.target.value)}
                  />
                  <Input
                    aria-label="Minute"
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={59}
                    placeholder="MM"
                    value={scheduleMinute}
                    onChange={(e) => setScheduleMinute(e.target.value)}
                  />
                  <Select value={schedulePeriod} onValueChange={(v) => setSchedulePeriod(v as "AM" | "PM")}>
                    <SelectTrigger aria-label="AM or PM">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="AM">AM</SelectItem>
                      <SelectItem value="PM">PM</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <p className="text-xs text-muted-foreground">
                Sent automatically at this date and time. You can cancel it any time before then from the
                Scheduled list.
              </p>
            </TabsContent>
          </Tabs>

          <Tabs value={sendMode} onValueChange={(v) => setSendMode(v as "all" | "selected")}>
            <TabsList className="grid w-full grid-cols-2">
              <TabsTrigger value="all">All Employees</TabsTrigger>
              <TabsTrigger value="selected">Select Employees</TabsTrigger>
            </TabsList>

            <TabsContent value="all" className="pt-4 text-sm text-muted-foreground">
              This will send the newsletter to every employee currently in the system. This may take some time depending on the number of employees.
            </TabsContent>

            <TabsContent value="selected" className="pt-4 space-y-3">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder="Search employees by name or email..."
                  className="pl-9"
                  value={employeeSearch}
                  onChange={(e) => {
                    setEmployeeSearch(e.target.value);
                    setEmployeePage(1);
                  }}
                />
              </div>

              <div className="border rounded-md max-h-56 overflow-y-auto divide-y">
                {employeesLoading ? (
                  <div className="p-4 text-sm text-muted-foreground">Loading employees...</div>
                ) : !employeesData?.employees?.length ? (
                  <div className="p-4 text-sm text-muted-foreground text-center">No employees found.</div>
                ) : (
                  employeesData.employees.map((emp) => (
                    <label
                      key={emp.id}
                      className="flex items-center gap-3 px-3 py-2 hover:bg-accent cursor-pointer text-sm"
                    >
                      <Checkbox
                        checked={selectedEmails.has(emp.employeeEmail)}
                        onCheckedChange={(checked) => toggleEmployee(emp.employeeEmail, !!checked)}
                      />
                      <div className="flex-1 min-w-0">
                        <div className="font-medium truncate">{emp.employeeName}</div>
                        <div className="text-xs text-muted-foreground truncate">{emp.employeeEmail}</div>
                      </div>
                    </label>
                  ))
                )}
              </div>

              <div className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-1.5 text-muted-foreground">
                  <Users className="h-3.5 w-3.5" />
                  {selectedEmails.size} selected
                </span>
                <div className="flex gap-1">
                  <Button type="button" variant="ghost" size="sm" className="h-7 px-2" onClick={selectAllOnPage}>
                    Select page
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2"
                    onClick={() => setSelectedEmails(new Set())}
                  >
                    Clear
                  </Button>
                </div>
              </div>

              {employeesData && employeesData.total > employeesData.pageSize ? (
                <div className="flex items-center justify-between">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={employeePage === 1}
                    onClick={() => setEmployeePage((p) => Math.max(1, p - 1))}
                  >
                    Previous
                  </Button>
                  <span className="text-xs text-muted-foreground">
                    Page {employeePage} of {Math.ceil(employeesData.total / employeesData.pageSize)}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={employeePage * employeesData.pageSize >= employeesData.total}
                    onClick={() => setEmployeePage((p) => p + 1)}
                  >
                    Next
                  </Button>
                </div>
              ) : null}
            </TabsContent>
          </Tabs>

          <DialogFooter className="mt-2">
            <Button variant="outline" onClick={() => setSendConfirmOpen(false)}>Cancel</Button>
            <Button
              onClick={handleSend}
              disabled={
                sendMutation.isPending ||
                scheduleMutation.isPending ||
                (sendMode === "selected" && selectedEmails.size === 0) ||
                (sendTiming === "schedule" && (!scheduleDate || !scheduleHour || !scheduleMinute))
              }
            >
              {sendMutation.isPending || scheduleMutation.isPending ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  {sendTiming === "schedule" ? "Scheduling..." : "Sending..."}
                </>
              ) : sendTiming === "schedule" ? (
                sendMode === "all" ? "Schedule for All" : `Schedule for ${selectedEmails.size} Selected`
              ) : sendMode === "all" ? (
                "Send to All"
              ) : (
                `Send to ${selectedEmails.size} Selected`
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={scheduledOpen} onOpenChange={(open) => { setScheduledOpen(open); if (!open) setScheduledPage(1); }}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Scheduled Newsletters</DialogTitle>
            <DialogDescription>
              Newsletters queued to send automatically at a future date and time. Cancel any of them before
              their scheduled time to stop the send.
            </DialogDescription>
          </DialogHeader>

          <div className="border rounded-md max-h-96 overflow-y-auto divide-y">
            {isScheduledLoading ? (
              <div className="p-4 text-sm text-muted-foreground">Loading...</div>
            ) : !scheduledData?.newsletters?.length ? (
              <div className="p-8 text-sm text-muted-foreground text-center">Nothing scheduled right now.</div>
            ) : (
              scheduledData.newsletters.map((nl) => (
                <div key={nl.id} className="flex items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <div className="font-medium truncate">{nl.title}</div>
                    <div className="text-xs text-muted-foreground truncate">
                      Sends {format(new Date(nl.scheduledAt), "MMM d, yyyy 'at' HH:mm")}
                      {nl.scheduledByAdminEmail ? ` · scheduled by ${nl.scheduledByAdminEmail}` : ""}
                      {" · "}
                      {nl.recipientCount != null ? `${nl.recipientCount} selected recipient${nl.recipientCount === 1 ? "" : "s"}` : "All employees"}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                      onClick={() => handleCancelSchedule(nl.id)}
                      disabled={cancellingScheduleId === nl.id}
                    >
                      {cancellingScheduleId === nl.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
                      ) : (
                        <X className="h-3.5 w-3.5 mr-1.5" />
                      )}
                      Cancel
                    </Button>
                  </div>
                </div>
              ))
            )}
          </div>

          {scheduledData && scheduledData.total > scheduledData.pageSize && (
            <div className="flex items-center justify-between pt-2">
              <Button
                variant="outline"
                size="sm"
                disabled={scheduledPage === 1}
                onClick={() => setScheduledPage((p) => Math.max(1, p - 1))}
              >
                Previous
              </Button>
              <span className="text-xs text-muted-foreground">
                Page {scheduledPage} of {Math.ceil(scheduledData.total / scheduledData.pageSize)}
              </span>
              <Button
                variant="outline"
                size="sm"
                disabled={scheduledPage * scheduledData.pageSize >= scheduledData.total}
                onClick={() => setScheduledPage((p) => p + 1)}
              >
                Next
              </Button>
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => setScheduledOpen(false)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </AppLayout>
  );
}