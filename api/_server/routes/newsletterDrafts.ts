import { Router, type IRouter, type RequestHandler } from "express";
import multer from "multer";
import { desc, eq } from "drizzle-orm";
import { db, newsletterDraftsTable } from "../../_lib/db/index.js";
import { requireAuth } from "../middlewares/requireAuth.js";
import { isMissingTableError } from "../lib/appSettings.js";
import { logAudit } from "../lib/auditLog.js";
import { deleteNewsletterDraft } from "../lib/newsletterDrafts.js";
import { createPdfLink, removePdfFromStorage, uploadPdfToStorage } from "../lib/pdfStorage.js";

const router: IRouter = Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 },
  defParamCharset: "utf8", // The file's name is shown again later, so it has to survive.
});

const MISSING_TABLE_MESSAGE =
  "Drafts aren't switched on yet. Run sql/create_newsletter_drafts.sql on the database first.";

// Like newsletters, drafts are shared by all admins. The PDF's place in storage
// stays on the server.
const DRAFT_COLUMNS = {
  id: newsletterDraftsTable.id,
  title: newsletterDraftsTable.title,
  topic: newsletterDraftsTable.topic,
  description: newsletterDraftsTable.description,
  themeId: newsletterDraftsTable.themeId,
  pdfName: newsletterDraftsTable.pdfName,
  updatedAt: newsletterDraftsTable.updatedAt,
  updatedByAdminEmail: newsletterDraftsTable.updatedByAdminEmail,
};

const parseId = (raw: string | string[]) => parseInt(Array.isArray(raw) ? raw[0] : raw, 10);

router.get("/newsletter-drafts", requireAuth, async (req, res): Promise<void> => {
  try {
    const drafts = await db.select(DRAFT_COLUMNS).from(newsletterDraftsTable).orderBy(desc(newsletterDraftsTable.updatedAt));
    res.json({ drafts });
  } catch (err) {
    if (isMissingTableError(err)) { res.status(503).json({ error: MISSING_TABLE_MESSAGE }); return; }
    req.log.error({ err }, "Failed to list newsletter drafts");
    res.status(500).json({ error: "Failed to load drafts" });
  }
});

// Creates a draft, or with an id saves changes to one. The text is always sent in
// full, the PDF only when it's new.
const saveDraft: RequestHandler = async (req, res): Promise<void> => {
  const id = req.params.id === undefined ? null : parseId(req.params.id);
  if (id !== null && isNaN(id)) { res.status(400).json({ error: "Invalid ID" }); return; }
  const body = (req.body ?? {}) as Record<string, string | undefined>;
  const file = req.file;
  if (file && file.mimetype !== "application/pdf") {
    res.status(400).json({ error: "Only PDF files are allowed" });
    return;
  }

  let newPdfPath: string | undefined;
  let saved: { id: number; title: string } | undefined;
  try {
    const [existing] = id === null
      ? []
      : await db.select().from(newsletterDraftsTable).where(eq(newsletterDraftsTable.id, id));
    if (id !== null && !existing) { res.status(404).json({ error: "This draft no longer exists" }); return; }

    if (file) newPdfPath = await uploadPdfToStorage(file.buffer, file.originalname);
    const values = {
      title: body.title?.trim() ?? "",
      topic: body.topic?.trim() ?? "",
      description: body.description?.trim() ?? "",
      themeId: Number(body.themeId) || null,
      ...(file && { pdfPath: newPdfPath, pdfName: file.originalname }),
      updatedByAdminEmail: (req as { adminEmail?: string }).adminEmail ?? null,
      updatedAt: new Date(),
    };
    [saved] = existing
      ? await db.update(newsletterDraftsTable).set(values).where(eq(newsletterDraftsTable.id, existing.id)).returning(DRAFT_COLUMNS)
      : await db.insert(newsletterDraftsTable).values(values).returning(DRAFT_COLUMNS);
    if (!saved) {
      if (newPdfPath) await removePdfFromStorage(newPdfPath);
      res.status(404).json({ error: "This draft no longer exists" });
      return;
    }

    // Only once the draft points at the new file is the old one safe to remove.
    if (newPdfPath && existing?.pdfPath) await removePdfFromStorage(existing.pdfPath);
  } catch (err) {
    // Before answering: on Vercel, work left for afterwards may never finish.
    if (newPdfPath) await removePdfFromStorage(newPdfPath);
    if (isMissingTableError(err)) { res.status(503).json({ error: MISSING_TABLE_MESSAGE }); return; }
    req.log.error({ err, id }, "Failed to save newsletter draft");
    res.status(500).json({ error: "Something went wrong. Try again." });
    return;
  }

  if (id === null) {
    await logAudit(req, { action: "newsletter.draft_create", targetType: "newsletter", targetLabel: saved.title || "Untitled" });
  }
  res.status(id === null ? 201 : 200).json(saved);
};

router.post("/newsletter-drafts", requireAuth, upload.single("pdf"), saveDraft);
router.patch("/newsletter-drafts/:id", requireAuth, upload.single("pdf"), saveDraft);

router.get("/newsletter-drafts/:id/pdf", requireAuth, async (req, res): Promise<void> => {
  const id = parseId(req.params.id);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid ID" }); return; }
  try {
    const [draft] = await db
      .select({ pdfPath: newsletterDraftsTable.pdfPath })
      .from(newsletterDraftsTable)
      .where(eq(newsletterDraftsTable.id, id));
    if (!draft?.pdfPath) { res.status(404).json({ error: "This draft has no PDF" }); return; }
    const link = await createPdfLink(draft.pdfPath);
    res.set("Cache-Control", "no-store"); // The link expires, and changes with the PDF.
    res.redirect(link);
  } catch (err) {
    req.log.error({ err, id }, "Failed to open a draft's PDF");
    res.status(500).json({ error: "Failed to open this draft's PDF" });
  }
});

router.delete("/newsletter-drafts/:id", requireAuth, async (req, res): Promise<void> => {
  const id = parseId(req.params.id);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid ID" }); return; }
  try {
    const deleted = await deleteNewsletterDraft(id);
    if (!deleted) { res.status(404).json({ error: "This draft no longer exists" }); return; }
    await logAudit(req, { action: "newsletter.draft_delete", targetType: "newsletter", targetLabel: deleted.title || "Untitled" });
    res.json({ message: "Draft deleted" });
  } catch (err) {
    req.log.error({ err, id }, "Failed to delete newsletter draft");
    res.status(500).json({ error: "Failed to delete the draft" });
  }
});

export default router;
