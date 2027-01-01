import { pgTable, text, timestamp } from "drizzle-orm/pg-core";

// Key/value settings admins can change from the app. Created by
// sql/create_app_settings.sql.
export const appSettingsTable = pgTable("app_settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedByAdminEmail: text("updated_by_admin_email"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
