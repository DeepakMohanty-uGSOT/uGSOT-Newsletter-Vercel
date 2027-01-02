// Tracks who opens the newsletter emails. Every email gets its own invisible
// image; when a mail app loads it (see routes/emailOpens.ts), that's an open.
//
// It's an estimate: some apps load images by themselves, others block them. And
// it only says the email was opened -- a PDF attachment can't be tracked.
import { and, eq, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import { db, emailLogsTable, emailOpensTable, employeesTable } from "../../_lib/db/index.js";
import { isMissingTableError } from "./appSettings.js";
import { logger } from "./logger.js";

/** Runs a query on email_opens; null if sql/create_email_opens.sql hasn't been run yet. */
async function ifTableExists<T>(query: PromiseLike<T>): Promise<T | null> {
  try {
    return await query;
  } catch (err) {
    if (isMissingTableError(err)) return null;
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Sending
// ---------------------------------------------------------------------------

/**
 * The website's address as mail apps can reach it, or null on a developer's own
 * computer, where an image in an email could never be loaded from.
 */
export function getPublicUrl(headers: Record<string, string | string[] | undefined>): string | null {
  const address =
    process.env.APP_URL?.trim() || process.env.VERCEL_PROJECT_PRODUCTION_URL || headers["x-forwarded-host"]?.toString();
  if (!address) return null;
  return (/^https?:\/\//i.test(address) ? address : `https://${address}`).replace(/\/+$/, "");
}

export async function isOpenTrackingReady(): Promise<boolean> {
  return (await ifTableExists(db.select({ id: emailOpensTable.emailLogId }).from(emailOpensTable).limit(1))) !== null;
}

export function addOpenTracker(html: string, publicUrl: string, token: string): string {
  const image = `<img src="${publicUrl}/api/i/${token}.gif" width="1" height="1" alt="" style="display:block;width:1px;height:1px;border:0;">`;
  // At the top, because Gmail cuts off the end of long emails.
  const bodyTag = /<body\b[^>]*>/i;
  return bodyTag.test(html) ? html.replace(bodyTag, (tag) => tag + image) : html + image;
}

/** Never throws: the email has already gone out, so at worst it isn't tracked. */
export async function startTracking(emailLogId: number, token: string): Promise<void> {
  try {
    await db.insert(emailOpensTable).values({ emailLogId, token });
  } catch (err) {
    logger.error({ err, emailLogId }, "Email sent, but its opens can't be tracked");
  }
}

// ---------------------------------------------------------------------------
// Recording
// ---------------------------------------------------------------------------

export async function recordOpen(token: string): Promise<void> {
  await ifTableExists(
    db
      .update(emailOpensTable)
      .set({
        firstOpenedAt: sql`coalesce(${emailOpensTable.firstOpenedAt}, now())`,
        lastOpenedAt: sql`now()`,
        openCount: sql`${emailOpensTable.openCount} + 1`,
      })
      .where(
        and(
          eq(emailOpensTable.token, token),
          // Mail apps often load an image twice in a row. That's one open.
          or(isNull(emailOpensTable.lastOpenedAt), lt(emailOpensTable.lastOpenedAt, sql`now() - interval '1 minute'`)),
        ),
      ),
  );
}

// ---------------------------------------------------------------------------
// Reporting
// ---------------------------------------------------------------------------

export interface EmailOpens {
  firstOpenedAt: Date | null;
  lastOpenedAt: Date | null;
  openCount: number;
}

/** The opens of these emails by log id. Emails that aren't in it weren't tracked. */
export async function getOpens(emailLogIds: number[]): Promise<Map<number, EmailOpens>> {
  if (emailLogIds.length === 0) return new Map();
  const rows = await ifTableExists(
    db
      .select({
        emailLogId: emailOpensTable.emailLogId,
        firstOpenedAt: emailOpensTable.firstOpenedAt,
        lastOpenedAt: emailOpensTable.lastOpenedAt,
        openCount: emailOpensTable.openCount,
      })
      .from(emailOpensTable)
      .where(sql`${emailOpensTable.emailLogId} = any(${sql.param(emailLogIds)}::int[])`),
  );
  return new Map((rows ?? []).map(({ emailLogId, ...opens }) => [emailLogId, opens]));
}

/** How many people got a newsletter and how many of them opened it, by newsletter id. Leaves out newsletters that were never tracked. */
export async function countOpens(newsletterIds: number[]): Promise<Map<number, { sentTo: number; opened: number }>> {
  if (newsletterIds.length === 0) return new Map();
  const person = sql`lower(trim(${emailLogsTable.employeeEmail}))`;
  const rows = await ifTableExists(
    db
      .select({
        newsletterId: emailLogsTable.newsletterId,
        sentTo: sql<number>`count(distinct ${person})::int`,
        opened: sql<number>`(count(distinct ${person}) filter (where ${isNotNull(emailOpensTable.firstOpenedAt)}))::int`,
      })
      .from(emailLogsTable)
      .leftJoin(emailOpensTable, eq(emailOpensTable.emailLogId, emailLogsTable.id))
      .where(
        and(
          sql`${emailLogsTable.newsletterId} = any(${sql.param(newsletterIds)}::int[])`,
          eq(emailLogsTable.deliveryStatus, "sent"),
        ),
      )
      .groupBy(emailLogsTable.newsletterId)
      .having(sql`count(${emailOpensTable.emailLogId}) > 0`),
  );
  return new Map((rows ?? []).map(({ newsletterId, ...counts }) => [newsletterId, counts]));
}

export interface PersonOpens extends EmailOpens {
  email: string;
  /** Null if they're no longer on the employee list. */
  name: string | null;
  employeeId: number | null;
  status: "opened" | "not_opened" | "not_tracked";
  emailsSent: number;
  lastSentAt: Date;
}

/** Everyone a newsletter was delivered to, and whether they opened it. One entry per person, however often it was sent. */
export async function getNewsletterOpens(newsletterId: number): Promise<PersonOpens[]> {
  const logs = await db
    .select({
      id: emailLogsTable.id,
      email: sql<string>`lower(trim(${emailLogsTable.employeeEmail}))`,
      sentAt: emailLogsTable.sentAt,
      name: employeesTable.employeeName,
      employeeId: employeesTable.id,
    })
    .from(emailLogsTable)
    .leftJoin(
      employeesTable,
      and(
        sql`lower(trim(${employeesTable.employeeEmail})) = lower(trim(${emailLogsTable.employeeEmail}))`,
        isNull(employeesTable.deletedAt),
      ),
    )
    .where(and(eq(emailLogsTable.newsletterId, newsletterId), eq(emailLogsTable.deliveryStatus, "sent")))
    .orderBy(emailLogsTable.sentAt, emailLogsTable.id);
  const opens = await getOpens(logs.map((log) => log.id));

  const people = new Map<string, PersonOpens>();
  for (const log of logs) {
    const person = people.get(log.email) ?? {
      email: log.email,
      name: log.name,
      employeeId: log.employeeId,
      status: "not_tracked" as const,
      emailsSent: 0,
      lastSentAt: log.sentAt,
      firstOpenedAt: null,
      lastOpenedAt: null,
      openCount: 0,
    };
    person.emailsSent += 1;
    person.lastSentAt = log.sentAt;

    const opened = opens.get(log.id);
    if (opened && person.status === "not_tracked") person.status = "not_opened";
    if (opened?.firstOpenedAt && opened.lastOpenedAt) {
      person.status = "opened";
      person.openCount += opened.openCount;
      if (!person.firstOpenedAt || opened.firstOpenedAt < person.firstOpenedAt) person.firstOpenedAt = opened.firstOpenedAt;
      if (!person.lastOpenedAt || opened.lastOpenedAt > person.lastOpenedAt) person.lastOpenedAt = opened.lastOpenedAt;
    }
    people.set(log.email, person);
  }
  return [...people.values()].sort((a, b) => (a.name ?? a.email).localeCompare(b.name ?? b.email));
}
