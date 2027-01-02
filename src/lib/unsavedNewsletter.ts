// A safety net: keeps what's typed in the newsletter form in this browser until
// it's saved as a draft or uploaded, so that reloading the page or going back
// loses nothing -- least of all details that AI was paid to write. The text goes
// in localStorage and the PDF, which is too big for that, in IndexedDB. A browser
// can refuse either (private windows, a full disk); then there's simply no safety
// net, which must never get in the way of the form.

export interface NewsletterText {
  title: string;
  topic: string;
  description: string;
  /** Empty for the active theme. */
  themeId: string;
}

export interface NewsletterForm extends NewsletterText {
  pdf: File | null;
}

/** Each admin has their own, in case they share a computer, and each draft too. */
export const unsavedSlot = (adminEmail: string, draftId?: number) =>
  draftId === undefined ? adminEmail : `${adminEmail}:${draftId}`;

const textKey = (slot: string) => `newsletter-draft:${slot}`;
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

export function keepText(slot: string, { title, topic, description, themeId }: NewsletterText): void {
  try {
    localStorage.setItem(textKey(slot), JSON.stringify({ title, topic, description, themeId }));
  } catch (err) {
    console.warn("Couldn't keep a copy of the newsletter form", err);
  }
}

export async function keepPdf(slot: string, pdf: File | null): Promise<void> {
  try {
    await withPdfs<unknown>("readwrite", (pdfs) => (pdf ? pdfs.put(pdf, slot) : pdfs.delete(slot)));
  } catch (err) {
    console.warn("Couldn't keep a copy of the newsletter's PDF", err);
  }
}

/** What was left unsaved. Its PDF is null unless a new one had been chosen. */
export async function loadUnsaved(slot: string): Promise<NewsletterForm | null> {
  try {
    const text = JSON.parse(localStorage.getItem(textKey(slot)) ?? "null") as NewsletterText | null;
    if (!text) return null;
    const pdf = await withPdfs<File | undefined>("readonly", (pdfs) => pdfs.get(slot)).catch(() => undefined);
    return { ...text, pdf: pdf ?? null };
  } catch (err) {
    console.warn("Couldn't load what was left in the newsletter form", err);
    return null;
  }
}

export async function forgetUnsaved(slot: string): Promise<void> {
  try {
    localStorage.removeItem(textKey(slot));
  } catch {
    // Nothing could have been kept either.
  }
  await keepPdf(slot, null);
}
