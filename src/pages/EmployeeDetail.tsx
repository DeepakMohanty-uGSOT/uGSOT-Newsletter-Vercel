import { useMemo, useState } from "react";
import { useParams, Link } from "wouter";
import { useHistoryState } from "wouter/use-browser-location";
import { format, startOfMonth, subMonths } from "date-fns";
import { AlertCircle, ChevronLeft, Download, Mail, MailOpen, Newspaper, Search, Send, UserPlus } from "lucide-react";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { AppLayout } from "@/components/layout/AppLayout";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ApiError } from "@/lib/api-client/custom-fetch";
import {
  employeeReportDownloadUrl,
  useEmployeeReport,
  type DeliveryStatus,
  type EmployeeReport,
  type EmployeeReportMissed,
  type EmployeeReportSend,
} from "@/lib/employeeReportApi";

const PAGE_SIZE = 10;

const STATUS: Record<DeliveryStatus, { label: string; variant: "default" | "destructive" | "secondary" }> = {
  sent: { label: "Sent", variant: "secondary" },
  failed: { label: "Failed", variant: "destructive" },
  pending: { label: "Pending", variant: "secondary" },
};

const MISSED_REASONS: Record<EmployeeReportMissed["reason"], string> = {
  failed: "Delivery failed",
  pending: "Delivery pending",
  before_added: "Sent before they were added",
  not_included: "Not included in the send",
};

const formatDay = (date: string) => format(new Date(date), "MMM d, yyyy");
const formatDayTime = (date: string) => format(new Date(date), "MMM d, yyyy, h:mm a");

function StatCard({ title, value, note, icon: Icon, alert }: {
  title: string;
  value: string | number;
  note: string;
  icon: typeof Mail;
  alert?: boolean;
}) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="text-sm font-medium">{title}</CardTitle>
        <Icon className={`h-4 w-4 ${alert ? "text-destructive" : "text-muted-foreground"}`} />
      </CardHeader>
      <CardContent>
        <div className="text-2xl font-bold">{value}</div>
        <p className="mt-1 text-xs text-muted-foreground">{note}</p>
      </CardContent>
    </Card>
  );
}

const chartConfig = {
  sent: { label: "Sent", color: "hsl(var(--chart-1))" },
  failed: { label: "Failed", color: "hsl(var(--chart-3))" },
} satisfies ChartConfig;

function MonthlyChart({ history }: { history: EmployeeReportSend[] }) {
  const months = useMemo(() => {
    const thisMonth = startOfMonth(new Date());
    const buckets = Array.from({ length: 12 }, (_, i) => {
      const start = subMonths(thisMonth, 11 - i);
      return { key: format(start, "yyyy-MM"), label: format(start, "MMM"), fullLabel: format(start, "MMMM yyyy"), sent: 0, failed: 0 };
    });
    const byKey = new Map(buckets.map((b) => [b.key, b]));
    for (const log of history) {
      const bucket = byKey.get(format(new Date(log.sentAt), "yyyy-MM"));
      if (bucket && log.status !== "pending") bucket[log.status] += 1;
    }
    return buckets;
  }, [history]);

  const hasFailed = months.some((m) => m.failed > 0);
  if (!hasFailed && months.every((m) => m.sent === 0)) {
    return (
      <div className="flex h-[200px] items-center justify-center text-sm text-muted-foreground">
        No emails in the last 12 months.
      </div>
    );
  }

  const axisTick = { fontSize: 11, fill: "hsl(var(--muted-foreground))" };
  // A stroke in the card's own colour leaves a small gap between the two parts.
  const gap = { stroke: "hsl(var(--card))", strokeWidth: 2 };
  return (
    <ChartContainer config={chartConfig} className="aspect-auto h-[200px] w-full">
      <BarChart data={months} accessibilityLayer>
        <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
        <XAxis dataKey="label" tickLine={false} axisLine={false} tick={axisTick} />
        <YAxis tickLine={false} axisLine={false} allowDecimals={false} width={28} tick={axisTick} />
        <ChartTooltip
          content={<ChartTooltipContent labelFormatter={(_, payload) => payload?.[0]?.payload.fullLabel} />}
        />
        {hasFailed && <ChartLegend content={<ChartLegendContent />} />}
        <Bar dataKey="sent" stackId="emails" fill="var(--color-sent)" maxBarSize={24} radius={hasFailed ? 0 : [4, 4, 0, 0]} {...(hasFailed ? gap : {})} />
        {hasFailed && <Bar dataKey="failed" stackId="emails" fill="var(--color-failed)" maxBarSize={24} radius={[4, 4, 0, 0]} {...gap} />}
      </BarChart>
    </ChartContainer>
  );
}

function Overview({ report }: { report: EmployeeReport }) {
  const { employee, summary, notReceived, scheduled } = report;
  const rows: [string, string][] = [
    ["Added to the list", formatDay(employee.createdAt)],
    ["First newsletter", summary.firstReceivedAt ? formatDay(summary.firstReceivedAt) : "None yet"],
    ["Latest newsletter", summary.lastReceivedAt ? formatDay(summary.lastReceivedAt) : "None yet"],
    ["Delivery rate", summary.deliveryRate === null ? "No emails yet" : `${summary.deliveryRate.toFixed(1)}%`],
    ["Not received", String(notReceived.length)],
    ["Scheduled for them", String(scheduled.length)],
  ];
  return (
    <dl className="divide-y text-sm">
      {rows.map(([label, value]) => (
        <div key={label} className="flex items-center justify-between gap-4 py-2.5 first:pt-0 last:pb-0">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="font-medium">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function NewsletterCell({ id, title, topic, deleted }: { id: number; title: string; topic: string; deleted?: boolean }) {
  return (
    <TableCell className="min-w-[180px]">
      {deleted ? (
        <span className="font-medium">
          {title} <span className="font-normal text-muted-foreground">(deleted)</span>
        </span>
      ) : (
        <Link href={`/newsletters/${id}`} className="font-medium hover:underline">{title}</Link>
      )}
      <div className="text-xs text-muted-foreground">{topic}</div>
    </TableCell>
  );
}

function OpenedCell({ status, opens }: EmployeeReportSend) {
  const opened = opens?.firstOpenedAt;
  return (
    <TableCell className="whitespace-nowrap">
      {status !== "sent" ? (
        <span className="text-muted-foreground">–</span>
      ) : !opens ? (
        <span className="text-sm text-muted-foreground">Not tracked</span>
      ) : opened ? (
        <>
          {formatDayTime(opened)}
          {opens.openCount > 1 && <div className="text-xs text-muted-foreground">{opens.openCount} times in total</div>}
        </>
      ) : (
        "Not opened"
      )}
    </TableCell>
  );
}

function EmptyRow({ colSpan, children }: { colSpan: number; children: string }) {
  return (
    <TableRow>
      <TableCell colSpan={colSpan} className="h-24 text-center text-muted-foreground">{children}</TableCell>
    </TableRow>
  );
}

function HistoryTable({ history }: { history: EmployeeReportSend[] }) {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<DeliveryStatus | "all">("all");
  const [page, setPage] = useState(1);

  const term = search.trim().toLowerCase();
  const matches = history.filter(
    (log) =>
      (status === "all" || log.status === status) &&
      (!term || log.title.toLowerCase().includes(term) || log.topic.toLowerCase().includes(term)),
  );
  const visible = matches.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  return (
    <>
      <div className="mb-4 flex flex-col gap-3 sm:flex-row">
        <div className="relative flex-1 sm:max-w-sm">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search newsletters..."
            aria-label="Search newsletters"
            className="pl-8"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
          />
        </div>
        <Select value={status} onValueChange={(v) => { setStatus(v as DeliveryStatus | "all"); setPage(1); }}>
          <SelectTrigger className="w-full sm:w-44" aria-label="Filter by status"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All statuses</SelectItem>
            <SelectItem value="sent">Sent</SelectItem>
            <SelectItem value="failed">Failed</SelectItem>
            <SelectItem value="pending">Pending</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <div className="rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Newsletter</TableHead>
              <TableHead>Date</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>First opened</TableHead>
              <TableHead>Details</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {visible.length === 0 ? (
              <EmptyRow colSpan={5}>
                {history.length === 0 ? "No newsletters have been sent to this employee yet." : "Nothing matches these filters."}
              </EmptyRow>
            ) : (
              visible.map((log) => (
                <TableRow key={log.id}>
                  <NewsletterCell id={log.newsletterId} title={log.title} topic={log.topic} deleted={log.newsletterDeleted} />
                  <TableCell className="whitespace-nowrap">{formatDayTime(log.sentAt)}</TableCell>
                  <TableCell><Badge variant={STATUS[log.status].variant}>{STATUS[log.status].label}</Badge></TableCell>
                  <OpenedCell {...log} />
                  <TableCell className="min-w-[160px] max-w-sm break-words text-sm text-muted-foreground">
                    {log.errorMessage ?? (log.isRepeat ? "Sent again" : "–")}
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
            Showing {(page - 1) * PAGE_SIZE + 1} to {Math.min(page * PAGE_SIZE, matches.length)} of {matches.length}
          </div>
          <div className="flex items-center space-x-2">
            <Button variant="outline" size="sm" onClick={() => setPage(page - 1)} disabled={page === 1}>Previous</Button>
            <Button variant="outline" size="sm" onClick={() => setPage(page + 1)} disabled={page * PAGE_SIZE >= matches.length}>Next</Button>
          </div>
        </div>
      )}
    </>
  );
}

function BackButton() {
  // The Employees page passes along its search, order and page number, so going
  // back lands on the same spot in the list.
  const state = useHistoryState<{ employeesUrl?: string } | null>();
  return (
    <Button asChild variant="ghost" className="-ml-4 text-muted-foreground hover:text-foreground">
      <Link href={state?.employeesUrl ?? "/employees"}>
        <ChevronLeft className="mr-2 h-4 w-4" />
        Back to Employees
      </Link>
    </Button>
  );
}

export default function EmployeeDetail() {
  const params = useParams();
  const id = parseInt(params.id || "0", 10) || 0;
  const { data: report, isLoading, error, refetch } = useEmployeeReport(id);

  if (isLoading) {
    return (
      <AppLayout>
        <div className="space-y-8">
          <Skeleton className="h-10 w-[300px]" />
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-32" />)}
          </div>
          <Skeleton className="h-[400px] w-full" />
        </div>
      </AppLayout>
    );
  }

  if (!report) {
    const loadFailed = error && !(error instanceof ApiError && error.status === 404);
    return (
      <AppLayout>
        <BackButton />
        <div className="py-12 text-center">
          <h2 className="text-2xl font-bold">{loadFailed ? "Couldn't load this report" : "Employee not found"}</h2>
          <p className="mt-2 text-muted-foreground">
            {loadFailed ? "Something went wrong on our side." : "They may have been deleted or replaced by a newer upload."}
          </p>
          {loadFailed && <Button className="mt-4" variant="outline" onClick={() => refetch()}>Try again</Button>}
        </div>
      </AppLayout>
    );
  }

  const { employee, summary, history, opened, notReceived, scheduled } = report;
  const notTracked = summary.newslettersReceived - summary.newslettersTracked;

  return (
    <AppLayout>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <BackButton />
        <Button asChild variant="outline">
          <a href={employeeReportDownloadUrl(employee.id)}>
            <Download />
            Download Report
          </a>
        </Button>
      </div>

      <div className="mb-8 flex items-center gap-4">
        <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xl font-semibold text-primary">
          {employee.employeeName.charAt(0).toUpperCase()}
        </div>
        <div className="min-w-0">
          <h1 className="break-words text-3xl font-bold tracking-tight">{employee.employeeName}</h1>
          <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
            <span className="flex items-center break-all"><Mail className="mr-1.5 h-3.5 w-3.5 shrink-0" />{employee.employeeEmail}</span>
            <span className="flex items-center"><UserPlus className="mr-1.5 h-3.5 w-3.5 shrink-0" />Added {formatDay(employee.createdAt)}</span>
          </div>
        </div>
      </div>

      <div className="mb-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          title="Newsletters received"
          value={summary.newslettersReceived}
          note={`of ${summary.newslettersSentOut} sent out`}
          icon={Newspaper}
        />
        <StatCard
          title="Emails sent"
          value={summary.emailsSent}
          note={summary.repeatEmails > 0 ? `including ${summary.repeatEmails} sent again` : "no repeats"}
          icon={Send}
        />
        <StatCard
          title="Failed deliveries"
          value={summary.emailsFailed}
          note={summary.emailsPending > 0 ? `${summary.emailsPending} still pending` : summary.emailsFailed > 0 ? "see Details below for why" : "no problems"}
          icon={AlertCircle}
          alert={summary.emailsFailed > 0}
        />
        <StatCard
          title="Newsletters opened"
          value={summary.newslettersTracked === 0 ? "–" : summary.newslettersOpened}
          note={
            summary.newslettersTracked === 0
              ? "not tracked yet"
              : `of ${summary.newslettersReceived} received${notTracked > 0 ? ` (${notTracked} not tracked)` : ""}`
          }
          icon={MailOpen}
        />
      </div>

      <div className="mb-8 grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader className="pb-4">
            <CardTitle className="text-base">Emails per month</CardTitle>
            <CardDescription>Last 12 months</CardDescription>
          </CardHeader>
          <CardContent><MonthlyChart history={history} /></CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-4">
            <CardTitle className="text-base">At a glance</CardTitle>
          </CardHeader>
          <CardContent><Overview report={report} /></CardContent>
        </Card>
      </div>

      <Tabs defaultValue="history">
        <div className="mb-3 overflow-x-auto">
          <TabsList>
            <TabsTrigger value="history">History ({history.length})</TabsTrigger>
            <TabsTrigger value="opened">Opened ({opened.length})</TabsTrigger>
            <TabsTrigger value="missed">Not received ({notReceived.length})</TabsTrigger>
            <TabsTrigger value="scheduled">Scheduled ({scheduled.length})</TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value="history">
          <HistoryTable history={history} />
        </TabsContent>

        <TabsContent value="opened">
          <p className="mb-4 text-sm text-muted-foreground">
            Newsletters whose email this employee opened.
            {notTracked > 0 && " Ones sent before open tracking was switched on can't be included."}
          </p>
          <div className="rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Newsletter</TableHead>
                  <TableHead>First opened</TableHead>
                  <TableHead>Last opened</TableHead>
                  <TableHead>Times opened</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {opened.length === 0 ? (
                  <EmptyRow colSpan={4}>
                    {summary.newslettersTracked === 0 ? "None of their emails have been tracked yet." : "They haven't opened any newsletter yet."}
                  </EmptyRow>
                ) : (
                  opened.map((nl) => (
                    <TableRow key={nl.newsletterId}>
                      <NewsletterCell id={nl.newsletterId} title={nl.title} topic={nl.topic} deleted={nl.newsletterDeleted} />
                      <TableCell className="whitespace-nowrap">{formatDayTime(nl.firstOpenedAt)}</TableCell>
                      <TableCell className="whitespace-nowrap">{formatDayTime(nl.lastOpenedAt)}</TableCell>
                      <TableCell>{nl.openCount}</TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </TabsContent>

        <TabsContent value="missed">
          <p className="mb-4 text-sm text-muted-foreground">Newsletters that went out but never reached this employee.</p>
          <div className="rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Newsletter</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead>Reason</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {notReceived.length === 0 ? (
                  <EmptyRow colSpan={3}>
                    {summary.newslettersSentOut === 0 ? "No newsletters have been sent out yet." : "They've received every newsletter sent out."}
                  </EmptyRow>
                ) : (
                  notReceived.map((nl) => (
                    <TableRow key={nl.newsletterId}>
                      <NewsletterCell id={nl.newsletterId} title={nl.title} topic={nl.topic} />
                      <TableCell className="whitespace-nowrap">{formatDayTime(nl.date)}</TableCell>
                      <TableCell>
                        <Badge variant={nl.reason === "failed" ? "destructive" : "secondary"}>{MISSED_REASONS[nl.reason]}</Badge>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </TabsContent>

        <TabsContent value="scheduled">
          <p className="mb-4 text-sm text-muted-foreground">Newsletters waiting to go out that include this employee.</p>
          <div className="rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Newsletter</TableHead>
                  <TableHead>Scheduled for</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {scheduled.length === 0 ? (
                  <EmptyRow colSpan={2}>Nothing is scheduled for this employee.</EmptyRow>
                ) : (
                  scheduled.map((nl) => (
                    <TableRow key={nl.newsletterId}>
                      <NewsletterCell id={nl.newsletterId} title={nl.title} topic={nl.topic} />
                      <TableCell className="whitespace-nowrap">{formatDayTime(nl.scheduledAt)}</TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </TabsContent>
      </Tabs>
    </AppLayout>
  );
}
