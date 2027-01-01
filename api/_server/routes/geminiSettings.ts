import { Router, type IRouter } from "express";
import { requireAuth } from "../middlewares/requireAuth.js";
import { requireSuperAdmin } from "../middlewares/requireSuperAdmin.js";
import { MISSING_SETTINGS_TABLE_MESSAGE, isMissingTableError } from "../lib/appSettings.js";
import { logAudit } from "../lib/auditLog.js";
import { GeminiError, checkGemini, getGeminiSettings, saveGeminiKey, saveGeminiModel } from "../lib/gemini.js";

const router: IRouter = Router();

// The key itself never goes back to the browser, only enough to recognise it.
const endingOf = (key: string) => key.slice(-4);

async function describeSettings() {
  const { apiKey, model, savedKey } = await getGeminiSettings();
  return {
    source: apiKey ? (savedKey ? "saved" : "server") : null,
    keyEnding: apiKey ? endingOf(apiKey) : null,
    updatedAt: savedKey?.updatedAt ?? null,
    updatedByAdminEmail: savedKey?.updatedByAdminEmail ?? null,
    model,
  };
}

// "models/gemini-3.6-flash" and "Gemini 3.6 Flash" both mean gemini-3.6-flash.
function toModelId(value: string): string {
  return value.trim().toLowerCase().replace(/^models\//, "").replace(/\s+/g, "-");
}

router.get("/settings/gemini", requireAuth, requireSuperAdmin, async (_req, res): Promise<void> => {
  res.json(await describeSettings());
});

// Changes the key, the model or both; whatever is left out stays as it is. They
// are tried together first. A key Google rejects or a model it doesn't have
// isn't saved; a key that works but has, say, no credit left is, with `problem`
// saying what's wrong.
router.put("/settings/gemini", requireAuth, requireSuperAdmin, async (req, res): Promise<void> => {
  const body = (req.body ?? {}) as { apiKey?: unknown; model?: unknown };
  const newKey = String(body.apiKey ?? "").trim();
  const newModel = toModelId(String(body.model ?? ""));
  if (!newKey && !newModel) {
    res.status(400).json({ error: "Add a key or choose a model first." });
    return;
  }
  if (newKey && !/^[\x21-\x7e]{20,300}$/.test(newKey)) {
    res.status(400).json({ error: "That doesn't look like a Gemini API key. Copy the whole key, with nothing else around it." });
    return;
  }
  if (newModel && !/^[a-z0-9][a-z0-9.-]{2,79}$/.test(newModel)) {
    res.status(400).json({ error: "That doesn't look like a Gemini model. It should look like gemini-3.6-flash." });
    return;
  }

  const current = await getGeminiSettings();
  const apiKey = newKey || current.apiKey;
  const model = newModel || current.model;
  if (!apiKey) {
    res.status(400).json({ error: "Paste a Gemini API key first." });
    return;
  }

  const { problem, backupModel } = await checkGemini({ apiKey, model });
  if (problem) req.log.warn({ code: problem.code, detail: problem.detail, model }, "New Gemini settings have a problem");
  if (problem?.code === "bad_key") {
    res.status(400).json({
      error: newKey
        ? "Google didn't accept this key, so nothing was saved. Check that you copied all of it, or create a new one."
        : "Google no longer accepts the current key, so nothing was saved. Paste a new key too.",
    });
    return;
  }
  if (problem?.code === "bad_model") {
    res.status(400).json({ error: `The model "${model}" can't be used with this key, so nothing was saved. Choose another model.` });
    return;
  }

  const adminEmail = (req as { adminEmail?: string }).adminEmail ?? null;
  try {
    if (newModel) await saveGeminiModel(newModel, adminEmail);
    if (newKey) await saveGeminiKey(newKey, adminEmail);
  } catch (err) {
    if (!isMissingTableError(err)) throw err;
    req.log.error({ err }, "app_settings table is missing");
    res.status(503).json({ error: MISSING_SETTINGS_TABLE_MESSAGE });
    return;
  }

  await logAudit(req, {
    action: "settings.gemini_key_change",
    targetType: "settings",
    targetLabel: "Gemini",
    metadata: { ...(newKey && { keyEnding: endingOf(newKey) }), model },
  });
  res.json({ settings: await describeSettings(), problem: problem?.toResponse() ?? null, backupModel });
});

router.post("/settings/gemini/check", requireAuth, requireSuperAdmin, async (req, res): Promise<void> => {
  const { apiKey, model } = await getGeminiSettings();
  const { problem, backupModel } = apiKey
    ? await checkGemini({ apiKey, model })
    : { problem: new GeminiError("no_key"), backupModel: null };
  if (problem?.detail) req.log.warn({ code: problem.code, detail: problem.detail, model }, "Gemini check found a problem");
  res.json({ problem: problem?.toResponse() ?? null, backupModel });
});

export default router;
