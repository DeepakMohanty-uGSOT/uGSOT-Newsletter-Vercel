import { eq } from "drizzle-orm";
import { db, newsletterDraftsTable } from "../../_lib/db/index.js";
import { removePdfFromStorage } from "./pdfStorage.js";

/** Deletes a draft and its PDF. Returns its title, or null if there is no such draft. */
export async function deleteNewsletterDraft(id: number): Promise<{ title: string } | null> {
  const [deleted] = await db
    .delete(newsletterDraftsTable)
    .where(eq(newsletterDraftsTable.id, id))
    .returning({ title: newsletterDraftsTable.title, pdfPath: newsletterDraftsTable.pdfPath });
  if (!deleted) return null;
  if (deleted.pdfPath) await removePdfFromStorage(deleted.pdfPath);
  return { title: deleted.title };
}
