import { Router, type IRouter } from "express";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { db, employeesTable, emailLogsTable, newslettersTable } from "../../_lib/db/index.js";
import { requireAuth } from "../middlewares/requireAuth.js";
import { getOpens } from "../lib/emailOpens.js";
import { EXCEL_TYPE, buildExcelFile, dateFormatter, fileSlug, type ExcelSheet } from "../lib/excelReport.js";

const router: IRouter = Router();

// Why a newsletter that went out isn't in someone's inbox.
type MissedReason = "failed" | "pending" | "before_added" | "not_included";

interface OpenedNewsletter {
  newsletterId: number;
  title: string;
  topic: string;
  newsletterDeleted: boolean;
  firstOpenedAt: Date;
  lastOpenedAt: Date;
  openCount: number;
}

// Resend's rejections are stored as the raw JSON it returned. Only the
// message inside is useful to a reader.
function readableError(raw: string | null): string | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { message?: unknown };
    if (typeof parsed?.message === "string" && parsed.message) return parsed.message;
  } catch {
    // Not JSON, so it's already plain text.
  }
  return raw;
}

// A null recipient list means "every employee at send time".
function isScheduledFor(recipients: string | null, email: string): boolean {
  if (!recipients) return true;
  try {
    return (JSON.parse(recipients) as string[]).some((r) => r.trim().toLowerCase() === email);
  } catch {
    return true;
  }
}

// Everything on record about one employee. Email logs are keyed by address,
// not employee id, so the history survives the employee list being replaced
// by a new upload -- but not the employee's address being edited.
async function buildEmployeeReport(id: number) {
  const [employee] = await db
    .select({
      id: employeesTable.id,
      employeeName: employeesTable.employeeName,
      employeeEmail: employeesTable.employeeEmail,
      createdAt: employeesTable.createdAt,
    })
    .from(employeesTable)
    .where(and(eq(employeesTable.id, id), isNull(employeesTable.deletedAt)));
  if (!employee) return null;

  const email = employee.employeeEmail.trim().toLowerCase();

  const [logs, sentOut, scheduled] = await Promise.all([
    db
      .select({
        id: emailLogsTable.id,
        newsletterId: emailLogsTable.newsletterId,
        title: newslettersTable.title,
        topic: newslettersTable.topic,
        newsletterDeletedAt: newslettersTable.deletedAt,
        status: emailLogsTable.deliveryStatus,
        sentAt: emailLogsTable.sentAt,
        errorMessage: emailLogsTable.errorMessage,
      })
      .from(emailLogsTable)
      .innerJoin(newslettersTable, eq(emailLogsTable.newsletterId, newslettersTable.id))
      .where(sql`lower(trim(${emailLogsTable.employeeEmail})) = ${email}`)
      .orderBy(desc(emailLogsTable.sentAt), desc(emailLogsTable.id)),
    // Every newsletter with a send on record, and when it last reached anyone.
    db
      .select({
        newsletterId: newslettersTable.id,
        title: newslettersTable.title,
        topic: newslettersTable.topic,
        lastSentAt: sql<Date | null>`max(case when ${emailLogsTable.deliveryStatus} = 'sent' then ${emailLogsTable.sentAt} end)`.mapWith(
          emailLogsTable.sentAt,
        ),
      })
      .from(newslettersTable)
      .innerJoin(emailLogsTable, eq(newslettersTable.id, emailLogsTable.newsletterId))
      .where(isNull(newslettersTable.deletedAt))
      .groupBy(newslettersTable.id),
    db
      .select({
        newsletterId: newslettersTable.id,
        title: newslettersTable.title,
        topic: newslettersTable.topic,
        scheduledAt: newslettersTable.scheduledAt,
        recipients: newslettersTable.scheduledRecipients,
      })
      .from(newslettersTable)
      .where(and(eq(newslettersTable.scheduledStatus, "pending"), isNull(newslettersTable.deletedAt)))
      .orderBy(newslettersTable.scheduledAt),
  ]);

  const opens = await getOpens(logs.map((log) => log.id));
  // By newsletter, like "received": opening any one of its emails counts.
  const tracked = new Set<number>();
  const openedById = new Map<number, OpenedNewsletter>();
  for (const log of logs) {
    const emailOpens = opens.get(log.id);
    if (!emailOpens) continue;
    tracked.add(log.newsletterId);
    const { firstOpenedAt, lastOpenedAt, openCount } = emailOpens;
    if (!firstOpenedAt || !lastOpenedAt) continue;
    const other = openedById.get(log.newsletterId);
    openedById.set(log.newsletterId, {
      newsletterId: log.newsletterId,
      title: log.title,
      topic: log.topic,
      newsletterDeleted: log.newsletterDeletedAt !== null,
      firstOpenedAt: other && other.firstOpenedAt < firstOpenedAt ? other.firstOpenedAt : firstOpenedAt,
      lastOpenedAt: other && other.lastOpenedAt > lastOpenedAt ? other.lastOpenedAt : lastOpenedAt,
      openCount: openCount + (other?.openCount ?? 0),
    });
  }
  const opened = [...openedById.values()].sort((a, b) => b.lastOpenedAt.getTime() - a.lastOpenedAt.getTime());

  // Oldest first, so the second delivery of the same newsletter is the repeat.
  const received = new Set<number>();
  const repeatLogIds = new Set<number>();
  for (const log of [...logs].reverse()) {
    if (log.status !== "sent") continue;
    if (received.has(log.newsletterId)) repeatLogIds.add(log.id);
    received.add(log.newsletterId);
  }

  const notReceived: {
    newsletterId: number;
    title: string;
    topic: string;
    date: Date;
    reason: MissedReason;
  }[] = [];
  for (const { lastSentAt, ...newsletter } of sentOut) {
    if (received.has(newsletter.newsletterId)) continue;
    const ownAttempt = logs.find((log) => log.newsletterId === newsletter.newsletterId);
    const date = ownAttempt?.sentAt ?? lastSentAt;
    if (!date) continue; // Never reached anyone, and never tried for them.
    const reason: MissedReason = ownAttempt
      ? ownAttempt.status === "failed" ? "failed" : "pending"
      : date < employee.createdAt ? "before_added" : "not_included";
    notReceived.push({ ...newsletter, date, reason });
  }
  notReceived.sort((a, b) => b.date.getTime() - a.date.getTime());

  const delivered = logs.filter((log) => log.status === "sent");
  const failed = logs.filter((log) => log.status === "failed").length;
  const attempts = delivered.length + failed;

  return {
    employee,
    summary: {
      newslettersReceived: received.size,
      newslettersSentOut: received.size + notReceived.length,
      emailsSent: delivered.length,
      repeatEmails: repeatLogIds.size,
      emailsFailed: failed,
      emailsPending: logs.length - attempts,
      deliveryRate: attempts > 0 ? (delivered.length / attempts) * 100 : null,
      firstReceivedAt: delivered.at(-1)?.sentAt ?? null,
      lastReceivedAt: delivered[0]?.sentAt ?? null,
      newslettersTracked: tracked.size,
      newslettersOpened: opened.length,
    },
    history: logs.map(({ newsletterDeletedAt, errorMessage, ...log }) => ({
      ...log,
      newsletterDeleted: newsletterDeletedAt !== null,
      isRepeat: repeatLogIds.has(log.id),
      errorMessage: readableError(errorMessage),
      /** Null if this email wasn't tracked. */
      opens: opens.get(log.id) ?? null,
    })),
    opened,
    notReceived,
    scheduled: scheduled
      .filter((nl) => !received.has(nl.newsletterId) && isScheduledFor(nl.recipients, email))
      .map(({ recipients: _recipients, ...nl }) => nl),
  };
}

function parseId(raw: string | string[]): number {
  return parseInt(Array.isArray(raw) ? raw[0] : raw, 10);
}

router.get("/employees/:id/report", requireAuth, async (req, res): Promise<void> => {
  const id = parseId(req.params.id);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid ID" }); return; }

  try {
    const report = await buildEmployeeReport(id);
    if (!report) { res.status(404).json({ error: "Employee not found" }); return; }
    res.json(report);
  } catch (err) {
    req.log.error({ err, id }, "Failed to build employee report");
    res.status(500).json({ error: "Failed to load this employee's report" });
  }
});

const STATUS_LABELS: Record<string, string> = { sent: "Sent", failed: "Failed", pending: "Pending" };
const REASON_LABELS: Record<MissedReason, string> = {
  failed: "Delivery failed",
  pending: "Delivery pending",
  before_added: "Sent before they were added",
  not_included: "Not included in the send",
};

// The same report as an Excel workbook, one sheet per section.
router.get("/employees/:id/report/export", requireAuth, async (req, res): Promise<void> => {
  const id = parseId(req.params.id);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid ID" }); return; }

  try {
    const report = await buildEmployeeReport(id);
    if (!report) { res.status(404).json({ error: "Employee not found" }); return; }

    const { employee, summary } = report;
    const { zone, formatDate } = dateFormatter(req.query.tz);
    const sheets: ExcelSheet[] = [];
    const addSheet = (name: string, rows: unknown[][], widths: number[]) => sheets.push({ name, rows, widths });

    addSheet("Summary", [
      ["Employee", employee.employeeName],
      ["Email", employee.employeeEmail],
      ["Added", formatDate(employee.createdAt)],
      [],
      ["Newsletters received", summary.newslettersReceived],
      ["Newsletters sent out", summary.newslettersSentOut],
      ["Newsletters not received", report.notReceived.length],
      ["Emails sent", summary.emailsSent],
      ["Of those, repeats", summary.repeatEmails],
      ["Failed deliveries", summary.emailsFailed],
      ["Delivery rate", summary.deliveryRate === null ? "No emails yet" : `${summary.deliveryRate.toFixed(1)}%`],
      ["Newsletters opened", summary.newslettersTracked > 0 ? `${summary.newslettersOpened} of ${summary.newslettersReceived} received` : "Not tracked yet"],
      ["Newsletters not tracked", summary.newslettersReceived - summary.newslettersTracked],
      ["First newsletter", formatDate(summary.firstReceivedAt)],
      ["Latest newsletter", formatDate(summary.lastReceivedAt)],
      [],
      ["Report created", formatDate(new Date())],
      ["Time zone", zone],
    ], [26, 40]);

    addSheet("Newsletter history", [
      ["Date", "Newsletter", "Topic", "Status", "Opened", "First opened", "Times opened", "Details"],
      ...report.history.map((log) => [
        formatDate(log.sentAt),
        log.title,
        log.topic,
        STATUS_LABELS[log.status] ?? log.status,
        log.status !== "sent" ? "" : !log.opens ? "Not tracked" : log.opens.firstOpenedAt ? "Yes" : "No",
        formatDate(log.opens?.firstOpenedAt ?? null),
        log.opens?.openCount ?? "",
        log.errorMessage ?? (log.isRepeat ? "Sent again" : ""),
      ]),
    ], [18, 36, 24, 10, 12, 18, 13, 50]);

    if (report.opened.length > 0) {
      addSheet("Opened", [
        ["Newsletter", "Topic", "First opened", "Last opened", "Times opened"],
        ...report.opened.map((nl) => [nl.title, nl.topic, formatDate(nl.firstOpenedAt), formatDate(nl.lastOpenedAt), nl.openCount]),
      ], [36, 24, 18, 18, 13]);
    }

    addSheet("Not received", [
      ["Date", "Newsletter", "Topic", "Reason"],
      ...report.notReceived.map((nl) => [formatDate(nl.date), nl.title, nl.topic, REASON_LABELS[nl.reason]]),
    ], [18, 36, 24, 30]);

    if (report.scheduled.length > 0) {
      addSheet("Scheduled", [
        ["Scheduled for", "Newsletter", "Topic"],
        ...report.scheduled.map((nl) => [formatDate(nl.scheduledAt), nl.title, nl.topic]),
      ], [18, 36, 24]);
    }

    const slug = fileSlug(employee.employeeName) || String(id);

    res.setHeader("Content-Type", EXCEL_TYPE);
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="employee-report-${slug}-${formatDate(new Date()).slice(0, 10)}.xlsx"`,
    );
    res.send(buildExcelFile(sheets));
  } catch (err) {
    req.log.error({ err, id }, "Failed to export employee report");
    res.status(500).json({ error: "Failed to export this employee's report" });
  }
});

export default router;
