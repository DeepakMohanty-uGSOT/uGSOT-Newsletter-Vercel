// Key/value settings admins can change from the app (the app_settings table).
import { eq } from "drizzle-orm";
import { db, appSettingsTable } from "../../_lib/db/index.js";

export interface SavedSetting {
  value: string;
  updatedByAdminEmail: string | null;
  updatedAt: Date;
}

export const MISSING_SETTINGS_TABLE_MESSAGE =
  "The settings table doesn't exist yet. Run sql/create_app_settings.sql on the database first.";

// Postgres "undefined_table". Drizzle wraps driver errors, hence `cause`.
export function isMissingTableError(err: unknown): boolean {
  const e = err as { code?: string; cause?: { code?: string } } | null;
  return e?.code === "42P01" || e?.cause?.code === "42P01";
}

/** Null when it was never set, so the caller can use its own default. */
export async function getSetting(key: string): Promise<SavedSetting | null> {
  try {
    const [row] = await db
      .select({
        value: appSettingsTable.value,
        updatedByAdminEmail: appSettingsTable.updatedByAdminEmail,
        updatedAt: appSettingsTable.updatedAt,
      })
      .from(appSettingsTable)
      .where(eq(appSettingsTable.key, key));
    return row ?? null;
  } catch (err) {
    // sql/create_app_settings.sql hasn't been run yet, so nobody can have set
    // it either. Any other failure must surface: quietly using a default would
    // contradict what the admin saved.
    if (isMissingTableError(err)) return null;
    throw err;
  }
}

/** Fails with a "missing table" error if sql/create_app_settings.sql wasn't run. */
export async function saveSetting(key: string, value: string, adminEmail: string | null): Promise<void> {
  const row = { value, updatedByAdminEmail: adminEmail, updatedAt: new Date() };
  await db
    .insert(appSettingsTable)
    .values({ key, ...row })
    .onConflictDoUpdate({ target: appSettingsTable.key, set: row });
}
