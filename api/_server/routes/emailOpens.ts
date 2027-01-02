import { Router, type IRouter } from "express";
import { and, eq, isNull } from "drizzle-orm";
import { db, newslettersTable } from "../../_lib/db/index.js";
import { requireAuth } from "../middlewares/requireAuth.js";
import { getNewsletterOpens, isOpenTrackingReady, recordOpen, type PersonOpens } from "../lib/emailOpens.js";
import { EXCEL_TYPE, buildExcelFile, dateFormatter, fileSlug } from "../lib/excelReport.js";

const router: IRouter = Router();

// A see-through 1x1 GIF.
const PIXEL = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64");
const TOKEN = /^([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\.gif$/;

// The invisible image in every newsletter email. Mail apps load it without
// signing in, so it's public; it always looks the same and gives nothing away.
router.get("/i/:file", async (req, res): Promise<void> => {
  const token = TOKEN.exec(String(req.params.file))?.[1];
  if (token) {
    // Recorded before answering: Vercel may stop the function right after.
    await recordOpen(token).catch((err: unknown) => req.log.error({ err }, "Failed to record an email open"));
  }
  res.set("Content-Type", "image/gif");
  // Kept by nobody, so that opening the email again loads it again.
  res.set("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0, private");
  res.send(PIXEL);
});

async function buildOpensReport(newsletterId: number) {
  const [newsletter] = await db
    .select({ id: newslettersTable.id, title: newslettersTable.title, topic: newslettersTable.topic })
    .from(newslettersTable)
    .where(and(eq(newslettersTable.id, newsletterId), isNull(newslettersTable.deletedAt)));
  if (!newsletter) return null;

  const [people, trackingReady] = await Promise.all([getNewsletterOpens(newsletterId), isOpenTrackingReady()]);
  const withStatus = (status: PersonOpens["status"]) => people.filter((person) => person.status === status).length;
  const opened = withStatus("opened");
  const notOpened = withStatus("not_opened");
  const notTracked = withStatus("not_tracked");
  return {
    newsletter,
    trackingReady,
    summary: {
      sentTo: people.length,
      opened,
      notOpened,
      notTracked,
      /** Of everyone it was sent to. Null if nobody's email was tracked. */
      openRate: notTracked < people.length ? (opened / people.length) * 100 : null,
    },
    people,
  };
}

router.get("/newsletters/:id/opens", requireAuth, async (req, res): Promise<void> => {
  const id = parseInt(String(req.params.id), 10);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid ID" }); return; }
  try {
    const report = await buildOpensReport(id);
    if (!report) { res.status(404).json({ error: "Newsletter not found" }); return; }
    res.json(report);
  } catch (err) {
    req.log.error({ err, id }, "Failed to build the opens report");
    res.status(500).json({ error: "Failed to load who opened this newsletter" });
  }
});

const STATUS_LABELS: Record<PersonOpens["status"], string> = {
  opened: "Opened",
  not_opened: "Not opened",
  not_tracked: "Not tracked",
};

router.get("/newsletters/:id/opens/export", requireAuth, async (req, res): Promise<void> => {
  const id = parseInt(String(req.params.id), 10);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid ID" }); return; }
  try {
    const report = await buildOpensReport(id);
    if (!report) { res.status(404).json({ error: "Newsletter not found" }); return; }

    const { newsletter, summary, people } = report;
    const { zone, formatDate } = dateFormatter(req.query.tz);
    const file = buildExcelFile([
      {
        name: "Summary",
        widths: [26, 70],
        rows: [
          ["Newsletter", newsletter.title],
          ["Topic", newsletter.topic],
          [],
          ["People it was sent to", summary.sentTo],
          ["Opened", summary.opened],
          ["Not opened", summary.notOpened],
          ["Not tracked", summary.notTracked],
          ["Open rate", summary.openRate === null ? "Nothing tracked yet" : `${summary.openRate.toFixed(1)}%`],
          [],
          ["Good to know", "Opens are an estimate. Some mail apps load images by themselves and others block them."],
          ["", "Whether the attached PDF was opened can't be tracked."],
          [],
          ["Report created", formatDate(new Date())],
          ["Time zone", zone],
        ],
      },
      {
        name: "People",
        widths: [28, 34, 12, 18, 18, 13, 18, 12],
        rows: [
          ["Name", "Email", "Status", "First opened", "Last opened", "Times opened", "Last sent", "Emails sent"],
          ...people.map((person) => [
            person.name ?? "(no longer on the list)",
            person.email,
            STATUS_LABELS[person.status],
            formatDate(person.firstOpenedAt),
            formatDate(person.lastOpenedAt),
            person.status === "not_tracked" ? "" : person.openCount,
            formatDate(person.lastSentAt),
            person.emailsSent,
          ]),
        ],
      },
    ]);

    const slug = fileSlug(newsletter.title) || String(id);
    res.setHeader("Content-Type", EXCEL_TYPE);
    res.setHeader("Content-Disposition", `attachment; filename="opens-${slug}-${formatDate(new Date()).slice(0, 10)}.xlsx"`);
    res.send(file);
  } catch (err) {
    req.log.error({ err, id }, "Failed to export the opens report");
    res.status(500).json({ error: "Failed to export who opened this newsletter" });
  }
});

export default router;
