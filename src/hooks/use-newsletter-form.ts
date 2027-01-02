import { useEffect, useRef, useState } from "react";
import { downloadDraftPdf, type SavedDraft } from "@/lib/newsletterDraftsApi";
import { forgetUnsaved, keepPdf, keepText, loadUnsaved, type NewsletterForm } from "@/lib/unsavedNewsletter";

const EMPTY_FORM: NewsletterForm = { title: "", topic: "", description: "", themeId: "", pdf: null };

const TEXT_FIELDS = ["title", "topic", "description", "themeId"] as const;

/**
 * The newsletter being written: a new one, or a saved draft. Whatever isn't saved
 * yet is kept in this browser under `slot`, and comes back the next time.
 */
export function useNewsletterForm(slot: string, draft: SavedDraft | null) {
  const [form, setForm] = useState<NewsletterForm>(EMPTY_FORM);
  // What the form holds without any unsaved changes. Null while loading.
  const [saved, setSaved] = useState<NewsletterForm | null>(null);
  const [wasRestored, setWasRestored] = useState(false);
  const [pdfMissing, setPdfMissing] = useState(false);
  const keptPdf = useRef<File | null>(null);

  useEffect(() => {
    let isCurrent = true;
    const load = async () => {
      const [unsaved, draftPdf] = await Promise.all([
        loadUnsaved(slot),
        draft?.pdfName ? downloadDraftPdf(draft).catch(() => null) : null,
      ]);
      if (!isCurrent) return;
      const start: NewsletterForm = draft
        ? {
            title: draft.title,
            topic: draft.topic,
            description: draft.description,
            themeId: draft.themeId ? String(draft.themeId) : "",
            pdf: draftPdf,
          }
        : EMPTY_FORM;
      keptPdf.current = unsaved?.pdf ?? null;
      setSaved(start);
      setForm(unsaved ? { ...unsaved, pdf: unsaved.pdf ?? draftPdf } : start);
      setWasRestored(unsaved !== null);
      setPdfMissing(Boolean(draft?.pdfName) && !draftPdf && !unsaved?.pdf);
    };
    void load();
    return () => {
      isCurrent = false;
    };
    // A draft that's refreshed in the background must not replace what's being typed.
  }, [slot]);

  const pdfChanged = saved !== null && form.pdf !== saved.pdf;
  // For a new newsletter, a theme on its own isn't worth keeping.
  const isBlank = !draft && !form.pdf && !(form.title + form.topic + form.description).trim();
  const hasChanges =
    saved !== null && !isBlank && (pdfChanged || TEXT_FIELDS.some((field) => form[field] !== saved[field]));

  useEffect(() => {
    if (saved === null) return;
    if (!hasChanges) {
      keptPdf.current = null;
      void forgetUnsaved(slot);
      return;
    }
    keepText(slot, form);
    const pdfToKeep = pdfChanged ? form.pdf : null;
    if (pdfToKeep !== keptPdf.current) {
      keptPdf.current = pdfToKeep;
      void keepPdf(slot, pdfToKeep);
    }
  }, [slot, form, saved, hasChanges, pdfChanged]);

  return {
    form,
    setForm,
    isLoading: saved === null,
    hasChanges,
    pdfChanged,
    /** The form opened with changes that were never saved. */
    wasRestored: wasRestored && hasChanges,
    /** The draft has a PDF, but it couldn't be loaded. */
    pdfMissing: pdfMissing && !form.pdf,
    /** Undoes every unsaved change. */
    startOver: () => setForm(saved ?? EMPTY_FORM),
    /** For when the form is done with: nothing comes back next time. */
    forget: () => void forgetUnsaved(slot),
  };
}
