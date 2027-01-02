import { pgTable, integer, timestamp, uuid } from "drizzle-orm/pg-core";
import { emailLogsTable } from "./emailLogs.js";

// One row per tracked email. Created by sql/create_email_opens.sql, and kept
// apart from email_logs so that sending still works before that has been run.
export const emailOpensTable = pgTable("email_opens", {
  emailLogId: integer("email_log_id").primaryKey().references(() => emailLogsTable.id, { onDelete: "cascade" }),
  // Identifies the email in the address of its invisible image.
  token: uuid("token").notNull().unique(),
  firstOpenedAt: timestamp("first_opened_at", { withTimezone: true }),
  lastOpenedAt: timestamp("last_opened_at", { withTimezone: true }),
  openCount: integer("open_count").notNull().default(0),
});
