import { Router, type IRouter } from "express";
import multer from "multer";
import { and, count, desc, eq, gt, isNull, sql } from "drizzle-orm";
import { auditLogsTable, db, newslettersTable } from "../../_lib/db/index.js";
import { requireAuth } from "../middlewares/requireAuth.js";
import { logAudit } from "../lib/auditLog.js";
import { GeminiError, getGeminiSettings } from "../lib/gemini.js";
import { generateNewsletterDetails } from "../lib/newsletterDetails.js";

const router: IRouter = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 50 * 1024 * 1024 } });

// Every request costs money on a paid Gemini key. Counted from the audit log
// because on serverless each request may hit a different instance.
const MAX_REQUESTS_PER_HOUR = 30;

async function isOverHourlyLimit(adminEmail: string): Promise<boolean> {
  const [{ used }] = await db
    .select({ used: count() })
    .from(auditLogsTable)
    .where(
      and(
        eq(auditLogsTable.action, "newsletter.ai_details"),
        eq(auditLogsTable.adminEmail, adminEmail),
        gt(auditLogsTable.createdAt, new Date(Date.now() - 60 * 60 * 1000)),
      ),
    );
  return Number(used) >= MAX_REQUESTS_PER_HOUR;
}

// The latest newsletters show Gemini how this team likes to write.
async function getStyleExamples() {
  const rows = await db
    .select({
      topic: newslettersTable.topic,
      description: newslettersTable.description,
    })
    .from(newslettersTable)
    .where(isNull(newslettersTable.deletedAt))
    .orderBy(desc(newslettersTable.uploadedAt))
    .limit(3);
  return rows.map((row) => ({ ...row, description: row.description?.slice(0, 1500) }));
}

// One more than the highest "Issue 017" among the titles so far.
async function getNextIssueNumber(): Promise<number> {
  const [{ highest }] = await db
    .select({ highest: sql<number | null>`max(substring(${newslettersTable.title} from '(?i)issue ([0-9]{1,4})')::int)` })
    .from(newslettersTable)
    .where(isNull(newslettersTable.deletedAt));
  return Number(highest ?? 0) + 1;
}

// Suggests a title, topic and description for a PDF that hasn't been uploaded
// yet. The PDF isn't stored, and neither is the suggestion.
router.post("/newsletters/ai-details", requireAuth, upload.single("pdf"), async (req, res): Promise<void> => {
  if (!req.file) {
    res.status(400).json({ error: "PDF file is required" });
    return;
  }
  if (req.file.mimetype !== "application/pdf") {
    res.status(400).json({ error: "Only PDF files are allowed" });
    return;
  }

  const logUse = (succeeded: boolean, model: string) =>
    logAudit(req, {
      action: "newsletter.ai_details",
      targetType: "newsletter",
      targetLabel: req.file?.originalname,
      metadata: { model, succeeded },
    });

  let chosenModel: string | undefined; // Set once Gemini is about to be asked.
  try {
    const adminEmail = (req as { adminEmail?: string }).adminEmail ?? "unknown";
    if (await isOverHourlyLimit(adminEmail)) {
      res.status(429).json({ error: `You've used AI ${MAX_REQUESTS_PER_HOUR} times in the last hour. Try again later, or fill in the details yourself.` });
      return;
    }

    const { apiKey, model: wantedModel } = await getGeminiSettings();
    if (!apiKey) throw new GeminiError("no_key");

    const [examples, nextIssueNumber] = await Promise.all([getStyleExamples(), getNextIssueNumber()]);
    chosenModel = wantedModel;
    const { details, model } = await generateNewsletterDetails(
      { apiKey, model: chosenModel },
      req.file.buffer,
      examples,
      nextIssueNumber,
    );
    await logUse(true, model);
    res.json({ ...details, model, unavailableModel: model === chosenModel ? null : chosenModel });
  } catch (err) {
    if (err instanceof GeminiError) {
      req.log.error({ code: err.code, detail: err.detail }, "Newsletter AI details failed");
      if (chosenModel) await logUse(false, chosenModel);
      res.status(err.status).json(err.toResponse());
      return;
    }
    req.log.error({ err }, "Failed to generate newsletter details");
    res.status(500).json({ error: "Something went wrong. Fill in the details yourself, or try again." });
  }
});

export default router;
