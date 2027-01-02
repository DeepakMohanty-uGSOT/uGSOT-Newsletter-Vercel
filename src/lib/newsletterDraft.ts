// Keeps an unfinished newsletter in this browser, so closing the upload form or
// the page loses nothing -- least of all details that AI was paid to write.
// The text goes in localStorage and the PDF, which is too big for that, in
// IndexedDB. A browser can refuse either (private windows, a full disk); then
// there's simply no draft, which must never get in the way of uploading.

export interface NewsletterDraft {
  title: string;
  topic: string;
  description: string;
  /** Empty for the active theme. */
  themeId: string;
  pdf: File | null;
}

export type DraftText = Omit<NewsletterDraft, "pdf">;

export const EMPTY_DRAFT: NewsletterDraft = { title: "", topic: "", description: "", themeId: "", pdf: null };

/** A theme on its own isn't worth keeping. */
export function isDraftEmpty(draft: NewsletterDraft): boolean {
  return !draft.pdf && !draft.title.trim() && !draft.topic.trim() && !draft.description.trim();
}

// Each admin has their own draft, in case they share a computer.
const textKey = (owner: string) => `newsletter-draft:${owner}`;
const PDF_STORE = "pdfs";

let database: Promise<IDBDatabase> | undefined;

function openDatabase(): Promise<IDBDatabase> {
  database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open("newsletter-drafts", 1);
    request.onupgradeneeded = () => request.result.createObjectStore(PDF_STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return database;
}

async function withPdfs<T>(mode: IDBTransactionMode, action: (pdfs: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(PDF_STORE, mode);
    const request = action(transaction.objectStore(PDF_STORE));
    transaction.oncomplete = () => resolve(request.result);
    transaction.onabort = () => reject(transaction.error);
  });
}

export function saveDraftText(owner: string, { title, topic, description, themeId }: DraftText): void {
  try {
    localStorage.setItem(textKey(owner), JSON.stringify({ title, topic, description, themeId }));
  } catch (err) {
    console.warn("Couldn't save the newsletter draft", err);
  }
}

export async function saveDraftPdf(owner: string, pdf: File | null): Promise<void> {
  try {
    await withPdfs<unknown>("readwrite", (pdfs) => (pdf ? pdfs.put(pdf, owner) : pdfs.delete(owner)));
  } catch (err) {
    console.warn("Couldn't save the newsletter draft's PDF", err);
  }
}

export async function loadDraft(owner: string): Promise<NewsletterDraft | null> {
  try {
    const text = JSON.parse(localStorage.getItem(textKey(owner)) ?? "null") as DraftText | null;
    if (!text) return null;
    const pdf = await withPdfs<File | undefined>("readonly", (pdfs) => pdfs.get(owner)).catch(() => undefined);
    const draft = { ...EMPTY_DRAFT, ...text, pdf: pdf ?? null };
    return isDraftEmpty(draft) ? null : draft;
  } catch (err) {
    console.warn("Couldn't load the newsletter draft", err);
    return null;
  }
}

export async function deleteDraft(owner: string): Promise<void> {
  try {
    localStorage.removeItem(textKey(owner));
  } catch {
    // Nothing could have been saved either.
  }
  await saveDraftPdf(owner, null);
}
