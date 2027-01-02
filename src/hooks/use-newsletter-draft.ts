import { useEffect, useRef, useState } from "react";
import {
  EMPTY_DRAFT,
  deleteDraft,
  isDraftEmpty,
  loadDraft,
  saveDraftPdf,
  saveDraftText,
  type NewsletterDraft,
} from "@/lib/newsletterDraft";

/** The newsletter being prepared. Every change is saved in this browser until it's uploaded or discarded. */
export function useNewsletterDraft(owner: string | undefined) {
  const [draft, setDraft] = useState<NewsletterDraft>(EMPTY_DRAFT);
  const [isLoaded, setIsLoaded] = useState(false);
  // What the browser has saved, so that only changes are written.
  const saved = useRef<NewsletterDraft>(EMPTY_DRAFT);

  useEffect(() => {
    if (!owner) return;
    let isCurrent = true;
    void loadDraft(owner).then((loaded) => {
      if (!isCurrent) return;
      if (loaded) {
        saved.current = loaded;
        // Anything typed before this loaded is newer.
        setDraft((current) => (isDraftEmpty(current) ? loaded : current));
      }
      setIsLoaded(true);
    });
    return () => {
      isCurrent = false;
    };
  }, [owner]);

  useEffect(() => {
    if (!owner || !isLoaded || draft === saved.current) return;
    const hadSamePdf = draft.pdf === saved.current.pdf;
    saved.current = draft;
    if (isDraftEmpty(draft)) {
      void deleteDraft(owner);
      return;
    }
    saveDraftText(owner, draft);
    if (!hadSamePdf) void saveDraftPdf(owner, draft.pdf);
  }, [owner, isLoaded, draft]);

  return { draft, setDraft, hasDraft: !isDraftEmpty(draft) };
}
