import { pgTable, serial, text, timestamp, integer } from "drizzle-orm/pg-core";

// Newsletters that have been started but not uploaded yet. Created by
// sql/create_newsletter_drafts.sql. Everything can be missing: that's what makes
// it a draft.
export const newsletterDraftsTable = pgTable("newsletter_drafts", {
  id: serial("id").primaryKey(),
  title: text("title").notNull().default(""),
  topic: text("topic").notNull().default(""),
  description: text("description").notNull().default(""),
  /** Null for whichever theme is active. */
  themeId: integer("theme_id"),
  pdfPath: text("pdf_path"),
  /** What the file was called on the admin's computer. */
  pdfName: text("pdf_name"),
  updatedByAdminEmail: text("updated_by_admin_email"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
