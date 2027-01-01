// The password a new admin gets when whoever adds them doesn't set one.
//
// Stored as plain text on purpose: super admins need to read it to pass it on.
// It only ever works until the new admin's first sign-in, where they're forced
// to replace it (see mustChangePassword).
import { eq } from "drizzle-orm";
import { db, appSettingsTable } from "../../_lib/db/index.js";

const SETTING_KEY = "default_admin_password";
const BUILT_IN_DEFAULT = "newuser@123";

// Postgres "undefined_table". Drizzle wraps driver errors, hence `cause`.
export function isMissingTableError(err: unknown): boolean {
  const e = err as { code?: string; cause?: { code?: string } } | null;
  return e?.code === "42P01" || e?.cause?.code === "42P01";
}

export async function getDefaultPassword(): Promise<string> {
  try {
    const [row] = await db
      .select({ value: appSettingsTable.value })
      .from(appSettingsTable)
      .where(eq(appSettingsTable.key, SETTING_KEY));
    return row?.value ?? BUILT_IN_DEFAULT;
  } catch (err) {
    // sql/create_app_settings.sql hasn't been run yet, so nobody can have
    // changed it either. Any other failure must surface: silently using a
    // different password than the one on screen would lock the new admin out.
    if (isMissingTableError(err)) return BUILT_IN_DEFAULT;
    throw err;
  }
}

export async function setDefaultPassword(value: string, adminEmail: string | null): Promise<void> {
  const row = { value, updatedByAdminEmail: adminEmail, updatedAt: new Date() };
  await db
    .insert(appSettingsTable)
    .values({ key: SETTING_KEY, ...row })
    .onConflictDoUpdate({ target: appSettingsTable.key, set: row });
}
