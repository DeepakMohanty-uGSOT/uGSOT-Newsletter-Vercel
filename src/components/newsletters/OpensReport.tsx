import { useState } from "react";
import { Link } from "wouter";
import { format } from "date-fns";
import { Download, Loader2, MailOpen, Search, Send } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import {
  opensDownloadUrl,
  useNewsletterOpens,
  useSendReminder,
  type NewsletterOpens,
  type OpenStatus,
  type PersonOpens,
} from "@/lib/newsletterOpensApi";

const PAGE_SIZE = 10;

const STATUS: Record<OpenStatus, { label: string; variant: "default" | "secondary" | "outline" }> = {
  opened: { label: "Opened", variant: "default" },
  not_opened: { label: "Not opened", variant: "secondary" },
  not_tracked: { label: "Not tracked", variant: "outline" },
};

const formatDayTime = (date: string | null) => (date ? format(new Date(date), "MMM d, yyyy, h:mm a") : "–");

/** Who opened a newsletter's email, with a reminder for those who didn't. */
export function OpensReport({ newsletterId }: { newsletterId: number }) {
  const { data: report, isError } = useNewsletterOpens(newsletterId);
  const tracked = report ? report.summary.opened + report.summary.notOpened : 0;

  return (
    <Card>
      <CardHeader className="flex flex-col gap-4 space-y-0 lg:flex-row lg:items-start lg:justify-between">
        <div className="space-y-1.5">
          <CardTitle>Who opened it</CardTitle>
          <CardDescription className="max-w-2xl">
            Shows who opened the email. It can't tell whether they opened the attached PDF. Some mail apps load images by
            themselves and others block them, so treat this as a close estimate.
          </CardDescription>
        </div>
        {report && tracked > 0 && (
          <div className="flex shrink-0 flex-wrap gap-2">
            <ReminderButton newsletterId={newsletterId} people={report.people} />
            <Button asChild variant="outline">
              <a href={opensDownloadUrl(newsletterId)}>
                <Download />
                Download Report
              </a>
            </Button>
          </div>
        )}
      </CardHeader>
      <CardContent>
        {isError ? (
          <p role="alert" className="text-sm text-destructive">Could not load who opened this newsletter.</p>
        ) : !report ? (
          <Skeleton className="h-40 w-full" />
        ) : tracked > 0 ? (
          <PeopleTable report={report} />
        ) : (
          <div className="flex items-center gap-3 rounded-md border p-4 text-sm text-muted-foreground">
            <MailOpen className="h-5 w-5 shrink-0" />
            {!report.trackingReady
              ? "Open tracking isn't switched on yet. Run the file sql/create_email_opens.sql in Supabase to switch it on."
              : report.summary.sentTo === 0
                ? "This newsletter hasn't been sent to anyone yet."
                : "This newsletter's emails weren't tracked. Opens are recorded for newsletters sent from the live website after tracking was switched on."}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function ReminderButton({ newsletterId, people }: { newsletterId: number; people: PersonOpens[] }) {
  const { toast } = useToast();
  const reminder = useSendReminder(newsletterId);
  const [open, setOpen] = useState(false);
  const count = people.filter((person) => person.status === "not_opened" && person.employeeId !== null).length;
  const who = count === 1 ? "1 person" : `${count} people`;

  const send = () =>
    reminder.mutate(undefined, {
      onSuccess: ({ sent, failed, total }) => {
        setOpen(false);
        toast(
          total === 0
            ? { title: "No reminder needed", description: "Everyone has opened it by now." }
            : { title: "Reminder sent", description: `Sent: ${sent}, Failed: ${failed}` },
        );
      },
      onError: () => {
        setOpen(false);
        toast({ variant: "destructive", title: "Failed to send the reminder", description: "Some emails may have gone out. Check the list before trying again." });
      },
    });

  return (
    <>
      <Button onClick={() => setOpen(true)} disabled={count === 0}>
        <Send />
        Send reminder
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Send a reminder to {who}?</DialogTitle>
            <DialogDescription>
              {count === 1 ? "The person who hasn't" : "Everyone who hasn't"} opened this newsletter gets it again, with the
              PDF attached and "Reminder:" at the start of the subject.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button onClick={send} disabled={reminder.isPending}>
              {reminder.isPending && <Loader2 className="animate-spin" />}
              {reminder.isPending ? "Sending..." : `Send to ${who}`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function PeopleTable({ report: { people, summary } }: { report: NewsletterOpens }) {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<OpenStatus | "all">("all");
  const [page, setPage] = useState(1);

  const term = search.trim().toLowerCase();
  const matches = people.filter(
    (person) =>
      (status === "all" || person.status === status) &&
      (!term || person.email.includes(term) || person.name?.toLowerCase().includes(term)),
  );
  // A refresh can leave fewer pages than the one being looked at.
  const currentPage = Math.min(page, Math.max(1, Math.ceil(matches.length / PAGE_SIZE)));
  const visible = matches.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  return (
    <>
      <div className="mb-4 flex flex-col gap-3 sm:flex-row">
        <div className="relative flex-1 sm:max-w-sm">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search by name or email..."
            aria-label="Search people"
            className="pl-8"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
          />
        </div>
        <Select value={status} onValueChange={(v) => { setStatus(v as OpenStatus | "all"); setPage(1); }}>
          <SelectTrigger className="w-full sm:w-52" aria-label="Filter by opened"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Everyone ({summary.sentTo})</SelectItem>
            <SelectItem value="opened">Opened ({summary.opened})</SelectItem>
            <SelectItem value="not_opened">Not opened ({summary.notOpened})</SelectItem>
            {summary.notTracked > 0 && <SelectItem value="not_tracked">Not tracked ({summary.notTracked})</SelectItem>}
          </SelectContent>
        </Select>
      </div>

      <div className="rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Employee</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>First opened</TableHead>
              <TableHead>Last opened</TableHead>
              <TableHead>Times opened</TableHead>
              <TableHead>Last sent</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {visible.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="h-24 text-center text-muted-foreground">Nobody matches these filters.</TableCell>
              </TableRow>
            ) : (
              visible.map((person) => (
                <TableRow key={person.email}>
                  <TableCell className="min-w-[180px]">
                    {person.employeeId !== null ? (
                      <Link href={`/employees/${person.employeeId}`} className="font-medium hover:underline">{person.name}</Link>
                    ) : (
                      <span className="text-muted-foreground">No longer on the list</span>
                    )}
                    <div className="text-xs text-muted-foreground">{person.email}</div>
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    <Badge variant={STATUS[person.status].variant}>{STATUS[person.status].label}</Badge>
                  </TableCell>
                  <TableCell className="whitespace-nowrap">{formatDayTime(person.firstOpenedAt)}</TableCell>
                  <TableCell className="whitespace-nowrap">{formatDayTime(person.lastOpenedAt)}</TableCell>
                  <TableCell>{person.status === "not_tracked" ? "–" : person.openCount}</TableCell>
                  <TableCell className="whitespace-nowrap">
                    {formatDayTime(person.lastSentAt)}
                    {person.emailsSent > 1 && <div className="text-xs text-muted-foreground">{person.emailsSent} emails in total</div>}
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      {matches.length > PAGE_SIZE && (
        <div className="mt-4 flex items-center justify-between gap-2">
          <div className="text-sm text-muted-foreground">
            Showing {(currentPage - 1) * PAGE_SIZE + 1} to {Math.min(currentPage * PAGE_SIZE, matches.length)} of {matches.length}
          </div>
          <div className="flex items-center space-x-2">
            <Button variant="outline" size="sm" onClick={() => setPage(currentPage - 1)} disabled={currentPage === 1}>Previous</Button>
            <Button variant="outline" size="sm" onClick={() => setPage(currentPage + 1)} disabled={currentPage * PAGE_SIZE >= matches.length}>Next</Button>
          </div>
        </div>
      )}
    </>
  );
}
