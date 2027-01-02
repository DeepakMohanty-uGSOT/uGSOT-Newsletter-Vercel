import { useEffect, useRef, useState } from "react";
import type { GeminiProblem } from "@/lib/geminiSettingsApi";
import {
  describeNewsletterAiError,
  generateNewsletterDetails,
  type NewsletterDetails,
  type NewsletterSuggestion,
} from "@/lib/newsletterAiApi";

export const DETAIL_FIELDS = ["title", "topic", "description"] as const;

interface FillState {
  /** The PDF all of this is about. */
  pdf: File | null;
  isReading: boolean;
  problem: GeminiProblem | null;
  lastFilled: NewsletterSuggestion | null;
}

interface AiFillOptions {
  pdf: File | null;
  details: NewsletterDetails;
  onFill: (update: (current: NewsletterDetails) => NewsletterDetails) => void;
}

/**
 * Has AI read the chosen PDF and write the title, topic and description. Lives
 * outside the upload form, so that closing the form doesn't throw away an answer
 * that's still on its way.
 */
export function useAiFill({ pdf, details, onFill }: AiFillOptions) {
  const [state, setState] = useState<FillState>({ pdf: null, isReading: false, problem: null, lastFilled: null });
  const { isReading, problem, lastFilled } =
    state.pdf === pdf ? state : { isReading: false, problem: null, lastFilled: null };

  // An answer about another PDF is no use, nor is one after leaving the page.
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), [pdf]);

  const fill = async (onlyEmpty: boolean) => {
    if (!pdf) return;
    const controller = new AbortController();
    request.current = controller;
    const before = details;
    setState({ pdf, isReading: true, problem: null, lastFilled });
    try {
      const suggestion = await generateNewsletterDetails(pdf, controller.signal);
      if (controller.signal.aborted) return;
      onFill((current) => {
        const next = { ...current };
        for (const field of DETAIL_FIELDS) {
          // Anything typed while waiting is newer than the suggestion.
          const editedMeanwhile = current[field] !== before[field];
          if (editedMeanwhile || (onlyEmpty && current[field].trim())) continue;
          next[field] = suggestion[field];
        }
        return next;
      });
      setState({ pdf, isReading: false, problem: null, lastFilled: suggestion });
    } catch (err) {
      if (controller.signal.aborted) return;
      setState({ pdf, isReading: false, problem: describeNewsletterAiError(err), lastFilled });
    }
  };

  const clearProblem = () => setState((current) => ({ ...current, problem: null }));

  return { isReading, problem, lastFilled, fill, clearProblem };
}

export type AiFill = ReturnType<typeof useAiFill>;
