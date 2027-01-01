import { Router, type IRouter } from "express";
import bcrypt from "bcryptjs";
import { and, count, eq, gt, sql } from "drizzle-orm";
import { db, adminsTable, auditLogsTable } from "../../_lib/db/index.js";
import { isTokenCurrent, signAuthToken, verifyAuthToken } from "../lib/authToken.js";
import { AUTH_COOKIE_NAME, AUTH_COOKIE_MAX_AGE_MS, authCookieOptions } from "../lib/authCookie.js";
import { requireAuth } from "../middlewares/requireAuth.js";
import { logAudit } from "../lib/auditLog.js";
import { logger } from "../lib/logger.js";

const router: IRouter = Router();

const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? "";
const ADMIN_PASSWORD_HASH = process.env.ADMIN_PASSWORD_HASH ?? "";
const ADMIN_PASSWORD_PLAIN = process.env.ADMIN_PASSWORD ?? "";

// Admin identity now lives entirely in the `admins` table (so accounts,
// roles, and password changes are all database-backed, not env-var-backed).
// The one exception is bootstrapping: on first-ever login, if no admins
// exist yet, the ADMIN_EMAIL/ADMIN_PASSWORD(_HASH) env vars are used once to
// create the permanent super admin account. Every login after that reads
// only from the database — changing the env vars later has no further
// effect, which is intentional.
async function ensureSuperAdminBootstrapped(): Promise<void> {
  const existing = await db.select({ id: adminsTable.id }).from(adminsTable).limit(1);
  if (existing.length > 0) return; // an admins table already has at least one row

  if (!ADMIN_EMAIL || !(ADMIN_PASSWORD_HASH || ADMIN_PASSWORD_PLAIN)) {
    return; // nothing to bootstrap from
  }

  const passwordHash = ADMIN_PASSWORD_HASH || (await bcrypt.hash(ADMIN_PASSWORD_PLAIN, 10));

  await db
    .insert(adminsTable)
    .values({
      email: ADMIN_EMAIL,
      passwordHash,
      role: "super_admin",
      mustChangePassword: false,
      createdBy: null,
    })
    .onConflictDoNothing();

  logger.info({ email: ADMIN_EMAIL }, "Bootstrapped initial super admin from environment variables");
}

// Failed logins are counted from the audit log rather than in memory, because
// on serverless each request may hit a different instance. The tight limit is
// per address, so a stranger guessing at an admin's email locks themselves out
// and not the admin; the looser one catches guesses spread over many addresses.
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILED_LOGINS_PER_ADDRESS = 10;
const MAX_FAILED_LOGINS_TOTAL = 100;

async function isLoginBlocked(adminId: number, ip: string): Promise<boolean> {
  const [failed] = await db
    .select({
      total: count(),
      fromAddress: sql<number>`cast(count(case when ${auditLogsTable.metadata} = ${JSON.stringify({ ip })} then 1 end) as int)`,
    })
    .from(auditLogsTable)
    .where(
      and(
        eq(auditLogsTable.action, "admin.login_failed"),
        eq(auditLogsTable.targetId, String(adminId)),
        gt(auditLogsTable.createdAt, new Date(Date.now() - LOGIN_WINDOW_MS)),
      ),
    );
  return failed.fromAddress >= MAX_FAILED_LOGINS_PER_ADDRESS || Number(failed.total) >= MAX_FAILED_LOGINS_TOTAL;
}

router.post("/auth/login", async (req, res): Promise<void> => {
  const { email, password } = req.body as { email?: string; password?: string };

  if (!email || !password) {
    res.status(400).json({ error: "Email and password are required" });
    return;
  }

  await ensureSuperAdminBootstrapped();

  const [admin] = await db.select().from(adminsTable).where(eq(adminsTable.email, email));

  if (!admin || !admin.isActive) {
    res.status(401).json({ error: "Invalid credentials" });
    return;
  }

  // Vercel sets x-real-ip itself, so callers can't spoof it there.
  const ip = String(req.headers["x-real-ip"] ?? req.ip ?? "unknown");
  if (await isLoginBlocked(admin.id, ip)) {
    res.status(429).json({ error: "Too many failed attempts. Try again in 15 minutes." });
    return;
  }

  const valid = await bcrypt.compare(password, admin.passwordHash);
  if (!valid) {
    // No adminEmail: whoever this was hasn't proven they're that admin.
    await logAudit(
      { log: req.log },
      { action: "admin.login_failed", targetType: "admin", targetId: admin.id, targetLabel: admin.email, metadata: { ip } },
    );
    res.status(401).json({ error: "Invalid credentials" });
    return;
  }

  const secret = process.env.SESSION_SECRET;
  if (!secret) {
    res.status(500).json({ error: "Server misconfigured: missing SESSION_SECRET" });
    return;
  }

  const token = signAuthToken(admin, secret, AUTH_COOKIE_MAX_AGE_MS);
  res.cookie(AUTH_COOKIE_NAME, token, authCookieOptions());
  req.log.info({ email: admin.email }, "Admin logged in");
  res.json({
    email: admin.email,
    role: admin.role,
    mustChangePassword: admin.mustChangePassword,
    loggedIn: true,
  });
});

router.post("/auth/logout", (req, res): void => {
  const { maxAge: _maxAge, ...clearOptions } = authCookieOptions();
  res.clearCookie(AUTH_COOKIE_NAME, clearOptions);
  res.json({ message: "Logged out" });
});

router.get("/auth/me", async (req, res): Promise<void> => {
  const secret = process.env.SESSION_SECRET;
  const token = (req.cookies as Record<string, string> | undefined)?.[AUTH_COOKIE_NAME];
  const payload = secret ? verifyAuthToken(token, secret) : null;

  if (!secret || !payload) {
    res.status(401).json({ error: "Not authenticated" });
    return;
  }

  const [admin] = await db.select().from(adminsTable).where(eq(adminsTable.email, payload.email));
  if (!admin || !admin.isActive || !isTokenCurrent(payload, admin.passwordHash, secret)) {
    res.status(401).json({ error: "Not authenticated" });
    return;
  }

  res.json({
    email: admin.email,
    role: admin.role,
    mustChangePassword: admin.mustChangePassword,
    loggedIn: true,
  });
});

// Reachable even while mustChangePassword is still true (see requireAuth's
// allow-list) — this is the one endpoint that lets someone escape that
// state. Works both for a forced first-time change and for a normal,
// voluntary password change later from Settings.
router.post("/auth/change-password", requireAuth, async (req, res): Promise<void> => {
  const { currentPassword, newPassword } = req.body as {
    currentPassword?: string;
    newPassword?: string;
  };

  if (!currentPassword || !newPassword) {
    res.status(400).json({ error: "Current and new password are required" });
    return;
  }
  if (newPassword.length < 8) {
    res.status(400).json({ error: "New password must be at least 8 characters" });
    return;
  }
  // Otherwise a new admin could "replace" the shared default with itself.
  if (newPassword === currentPassword) {
    res.status(400).json({ error: "Choose a password that's different from your current one" });
    return;
  }

  const adminEmail = (req as unknown as { adminEmail?: string }).adminEmail;
  if (!adminEmail) {
    res.status(401).json({ error: "Not authenticated" });
    return;
  }

  const [admin] = await db.select().from(adminsTable).where(eq(adminsTable.email, adminEmail));
  if (!admin) {
    res.status(401).json({ error: "Not authenticated" });
    return;
  }

  const valid = await bcrypt.compare(currentPassword, admin.passwordHash);
  if (!valid) {
    res.status(401).json({ error: "Current password is incorrect" });
    return;
  }

  const newHash = await bcrypt.hash(newPassword, 10);
  await db
    .update(adminsTable)
    .set({ passwordHash: newHash, mustChangePassword: false })
    .where(eq(adminsTable.id, admin.id));

  // Every existing session just stopped being valid; keep this one signed in.
  const secret = process.env.SESSION_SECRET;
  if (secret) {
    const token = signAuthToken({ email: admin.email, passwordHash: newHash }, secret, AUTH_COOKIE_MAX_AGE_MS);
    res.cookie(AUTH_COOKIE_NAME, token, authCookieOptions());
  }

  req.log.info({ email: admin.email }, "Admin changed their password");
  res.json({ message: "Password updated" });
});

export default router;
