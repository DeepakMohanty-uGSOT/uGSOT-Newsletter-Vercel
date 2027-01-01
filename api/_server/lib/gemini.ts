// Talks to Google's Gemini API, and turns its failures into something an admin
// can act on.
import { getSetting, saveSetting, type SavedSetting } from "./appSettings.js";
import { logger } from "./logger.js";

const INTERACTIONS_URL = "https://generativelanguage.googleapis.com/v1beta/interactions";
const DEFAULT_MODEL = "gemini-3.6-flash";
// Smaller models that stay available when the chosen one is overloaded. Limits
// are also counted per model, so these can still work once it has reached its own.
const BACKUP_MODELS = ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"];
const KEY_SETTING = "gemini_api_key";
const MODEL_SETTING = "gemini_model";
const CHECK_TIMEOUT_MS = 30_000;

export type GeminiErrorCode =
  | "no_key"
  | "bad_key"
  | "no_credit"
  | "billing_problem"
  | "daily_limit"
  | "limit_reached"
  | "too_fast"
  | "bad_model"
  | "unavailable"
  | "timeout"
  | "unreadable";

// The other failures concern the key, the account or the PDF, so another model
// would fail the same way.
const WORTH_TRYING_BACKUP = new Set<GeminiErrorCode>([
  "unavailable",
  "timeout",
  "bad_model",
  "daily_limit",
  "limit_reached",
  "too_fast",
]);

// `error` says what happened and `help` what to do about it. Google applies
// limits per project and credit per billing account, not per key -- so the help
// must not suggest that any new key will do.
const PROBLEMS: Record<GeminiErrorCode, { status: number; error: string; help: string }> = {
  no_key: {
    status: 503,
    error: "No Gemini API key has been added yet.",
    help: "Add one to let AI read your newsletters.",
  },
  bad_key: {
    status: 502,
    error: "Google didn't accept the Gemini API key.",
    help: "It may be mistyped, expired, deleted or blocked. Add a new key to carry on.",
  },
  no_credit: {
    status: 402,
    error: "Your Gemini credit has run out.",
    help: "Add credit in Google AI Studio and the same key will work again, or change to a key from a different billing account.",
  },
  billing_problem: {
    status: 402,
    error: "Google reports a billing problem with your Gemini account.",
    help: "Check your payment details in Google AI Studio, or change to a key from a different billing account.",
  },
  daily_limit: {
    status: 429,
    error: "You've reached today's Gemini limit.",
    help: "It resets at midnight US Pacific time. To carry on now, change to a key from a different Google project. A new key from the same project has the same limit.",
  },
  limit_reached: {
    status: 429,
    error: "Your Gemini usage limit has been reached.",
    help: "Wait a while and try again, or change to a key from a different Google project. A new key from the same project has the same limit.",
  },
  too_fast: {
    status: 429,
    error: "Gemini got too many requests at once.",
    help: "Wait a minute and try again. Your key is fine.",
  },
  bad_model: {
    status: 502,
    error: "The chosen Gemini model isn't available.",
    help: "It may have been retired, or your key can't use it. Choose another model.",
  },
  unavailable: {
    status: 502,
    error: "Gemini is too busy or not responding right now.",
    help: "This is on Google's side, not a problem with your key. Try again in a few minutes.",
  },
  timeout: {
    status: 504,
    error: "Gemini took too long to answer.",
    help: "Try again in a minute.",
  },
  unreadable: {
    status: 502,
    error: "Gemini couldn't get the details from this PDF.",
    help: "Try again, or fill them in yourself.",
  },
};

export class GeminiError extends Error {
  readonly status: number;
  readonly help: string;

  constructor(
    readonly code: GeminiErrorCode,
    /** What Gemini actually said, for the server log only. */
    readonly detail?: string,
  ) {
    super(PROBLEMS[code].error);
    this.name = "GeminiError";
    this.status = PROBLEMS[code].status;
    this.help = PROBLEMS[code].help;
  }

  /** The part that's safe to send to the browser. */
  toResponse() {
    return { error: this.message, help: this.help, code: this.code };
  }
}

/** What a request needs: the key, and the model to try first. */
export interface GeminiSetup {
  apiKey: string;
  model: string;
}

// What was saved from the Settings page wins over the server's GEMINI_API_KEY
// and GEMINI_MODEL, so both can be changed without a redeploy.
export async function getGeminiSettings(): Promise<{
  apiKey: string | null;
  model: string;
  /** Null if the key comes from the server's settings, or there is none. */
  savedKey: SavedSetting | null;
}> {
  const [savedKey, savedModel] = await Promise.all([getSetting(KEY_SETTING), getSetting(MODEL_SETTING)]);
  return {
    apiKey: savedKey?.value || process.env.GEMINI_API_KEY?.trim() || null,
    model: savedModel?.value || process.env.GEMINI_MODEL?.trim() || DEFAULT_MODEL,
    savedKey,
  };
}

export async function saveGeminiKey(apiKey: string, adminEmail: string | null): Promise<void> {
  await saveSetting(KEY_SETTING, apiKey, adminEmail);
}

export async function saveGeminiModel(model: string, adminEmail: string | null): Promise<void> {
  await saveSetting(MODEL_SETTING, model, adminEmail);
}

// https://aistudio.google.com/docs/api-errors
function codeForFailure(status: number, body: string): GeminiErrorCode {
  let reason = "";
  try {
    const error = (JSON.parse(body) as { error?: { code?: unknown; status?: unknown } }).error;
    reason = `${error?.code ?? ""} ${error?.status ?? ""}`.toLowerCase();
  } catch {
    // Not JSON: the status alone has to do.
  }

  if (status === 402) return "no_credit";
  if (status === 403 && /billing|payment|verification/i.test(body)) return "billing_problem";
  if (status === 401 || status === 403 || (status === 400 && /api[ _]key/i.test(body))) return "bad_key";
  if (status === 404) return "bad_model";
  if (status === 429) {
    if (reason.includes("quota_exceeded") || /per ?day|daily/i.test(body)) return "daily_limit";
    if (/rate_limit_exceeded|too_many_requests/.test(reason)) return "too_fast";
    return "limit_reached";
  }
  return status >= 500 ? "unavailable" : "unreadable";
}

// Only the parts of Google's "Interaction" object that are used here.
interface Interaction {
  status?: string;
  steps?: { type?: string; content?: { type?: string; text?: string }[] }[];
}

/** Sends one request to one model, or throws a GeminiError. */
async function callModel(
  { apiKey, model }: GeminiSetup,
  payload: Record<string, unknown>,
  timeoutMs: number,
): Promise<Interaction> {
  const signal = AbortSignal.timeout(timeoutMs);
  let status: number;
  let text: string;
  try {
    const response = await fetch(INTERACTIONS_URL, {
      method: "POST",
      headers: {
        "x-goog-api-key": apiKey,
        "Api-Revision": "2026-05-20",
        "Content-Type": "application/json",
      },
      // `store: false`, because otherwise Google keeps what's sent for up to 55 days.
      body: JSON.stringify({ model, store: false, ...payload }),
      signal,
    });
    status = response.status;
    text = await response.text();
  } catch (err) {
    throw signal.aborted ? new GeminiError("timeout") : new GeminiError("unavailable", String(err));
  }

  if (status < 200 || status >= 300) {
    throw new GeminiError(codeForFailure(status, text), `HTTP ${status}: ${text.slice(0, 1000)}`);
  }
  try {
    return JSON.parse(text) as Interaction;
  } catch {
    throw new GeminiError("unavailable", `Response wasn't JSON: ${text.slice(0, 300)}`);
  }
}

/**
 * Tries the chosen model, then the backups, within `timeoutMs` altogether.
 * `firstError` says why the chosen one didn't answer, if it didn't.
 */
async function callGemini(
  setup: GeminiSetup,
  payload: Record<string, unknown>,
  timeoutMs: number,
): Promise<{ interaction: Interaction; model: string; firstError?: GeminiError }> {
  const deadline = Date.now() + timeoutMs;
  const models = [...new Set([setup.model, ...BACKUP_MODELS])];
  let firstError: GeminiError | undefined;

  for (const model of models) {
    const timeLeft = deadline - Date.now();
    // An overloaded model can hang, so always keep time for the next one.
    const limit = Math.max(1, Math.round(model === models.at(-1) ? timeLeft : timeLeft * 0.6));
    try {
      return { interaction: await callModel({ ...setup, model }, payload, limit), model, firstError };
    } catch (err) {
      if (!(err instanceof GeminiError) || !WORTH_TRYING_BACKUP.has(err.code)) throw err;
      logger.warn({ model, code: err.code, detail: err.detail }, "Gemini model unavailable");
      firstError ??= err;
    }
  }
  throw firstError;
}

/** Runs a request and returns the text Gemini wrote, and which model wrote it. */
export async function askGemini(
  setup: GeminiSetup,
  payload: Record<string, unknown>,
  timeoutMs: number,
): Promise<{ output: string; model: string }> {
  const { interaction, model } = await callGemini(setup, payload, timeoutMs);
  const output = (interaction.steps ?? [])
    .filter((step) => step.type === "model_output")
    .flatMap((step) => step.content ?? [])
    .map((part) => part.text ?? "")
    .join("");
  if (interaction.status !== "completed" || !output) {
    throw new GeminiError("unreadable", `Status "${interaction.status}", ${output.length} characters of output`);
  }
  return { output, model };
}

/**
 * Finds out whether a key and model can be used. `problem` is null if they can;
 * `backupModel` is the one that answered if the chosen one is busy or at its
 * limit. Sends a real (tiny) request, because listing models succeeds even when
 * the credit is gone. Like the real use it asks for JSON, which rules out models
 * that only make images or speech.
 */
export async function checkGemini(
  setup: GeminiSetup,
): Promise<{ problem: GeminiError | null; backupModel: string | null }> {
  try {
    const { model, firstError } = await callGemini(setup, {
      input: [{ type: "text", text: "Set ok to true." }],
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"] },
      },
      generation_config: { thinking_level: "low", max_output_tokens: 256 },
    }, CHECK_TIMEOUT_MS);
    // A busy model comes back by itself; one that doesn't exist needs changing.
    if (firstError?.code === "bad_model") return { problem: firstError, backupModel: null };
    return { problem: null, backupModel: model === setup.model ? null : model };
  } catch (err) {
    if (!(err instanceof GeminiError)) throw err;
    // Nothing is wrong with this request, so the model can't handle it.
    const problem = err.code === "unreadable" ? new GeminiError("bad_model", err.detail) : err;
    return { problem, backupModel: null };
  }
}
