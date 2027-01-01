import { useEffect, useRef, useState } from "react";
import { Loader2, RotateCcw, Sparkles } from "lucide-react";
import { GeminiProblemNotice, SETTINGS_PROBLEM_CODES } from "@/components/gemini/GeminiProblemNotice";
import { GeminiSettingsDialog } from "@/components/gemini/GeminiSettingsDialog";
import { Button } from "@/components/ui/button";
import { getGetMeQueryKey, useGetMe } from "@/lib/api-client";
import { geminiModelName, type GeminiProblem } from "@/lib/geminiSettingsApi";
import {
  describeNewsletterAiError,
  generateNewsletterDetails,
  type NewsletterDetails,
  type NewsletterSuggestion,
} from "@/lib/newsletterAiApi";

const FIELDS = ["title", "topic", "description"] as const;

interface FillWithAiProps {
  /** The PDF chosen in the form; give this component a new `key` when it changes. */
  pdf: File | null;
  details: NewsletterDetails;
  onChange: (update: (current: NewsletterDetails) => NewsletterDetails) => void;
}

/** Reads the chosen PDF with AI and fills in the title, topic and description. */
export function FillWithAi({ pdf, details, onChange }: FillWithAiProps) {
  const [isReading, setIsReading] = useState(false);
  const [askBeforeReplacing, setAskBeforeReplacing] = useState(false);
  const [problem, setProblem] = useState<GeminiProblem | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [lastFilled, setLastFilled] = useState<NewsletterSuggestion | null>(null);

  // Closing the dialog or choosing another PDF drops an answer still on its way.
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  const { data: session } = useGetMe({ query: { queryKey: getGetMeQueryKey() } });
  const canChangeSettings = session?.role === "super_admin";
  const needsNewSettings = SETTINGS_PROBLEM_CODES.includes(problem?.code ?? "");

  const hasOwnText = FIELDS.some((f) => details[f].trim() && details[f] !== lastFilled?.[f]);
  const hasEmptyField = FIELDS.some((f) => !details[f].trim());

  const backupNote = lastFilled?.unavailableModel
    ? ` ${geminiModelName(lastFilled.unavailableModel)} wasn't available, so ${geminiModelName(lastFilled.model)} wrote this.`
    : "";

  const fill = async (onlyEmpty: boolean) => {
    if (!pdf) return;
    const controller = new AbortController();
    request.current = controller;
    const before = details;
    setAskBeforeReplacing(false);
    setProblem(null);
    setIsReading(true);
    try {
      const suggestion = await generateNewsletterDetails(pdf, controller.signal);
      if (controller.signal.aborted) return;
      onChange((current) => {
        const next = { ...current };
        for (const field of FIELDS) {
          // Anything typed while waiting is newer than the suggestion.
          const editedMeanwhile = current[field] !== before[field];
          if (editedMeanwhile || (onlyEmpty && current[field].trim())) continue;
          next[field] = suggestion[field];
        }
        return next;
      });
      setLastFilled(suggestion);
    } catch (err) {
      if (!controller.signal.aborted) setProblem(describeNewsletterAiError(err));
    } finally {
      if (!controller.signal.aborted) setIsReading(false);
    }
  };

  return (
    <div className="space-y-2 rounded-md border bg-secondary/30 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground" aria-live="polite">
          {isReading
            ? "Reading your PDF. This can take up to a minute."
            : lastFilled
              ? `Filled in by AI. Check names, dates and numbers before uploading.${backupNote}`
              : pdf
                ? "Let AI write the title, topic and description."
                : "Choose a PDF to let AI fill in the details."}
        </p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={!pdf || isReading || askBeforeReplacing}
          onClick={() => (hasOwnText ? setAskBeforeReplacing(true) : fill(false))}
        >
          {isReading ? <Loader2 className="animate-spin" /> : lastFilled ? <RotateCcw /> : <Sparkles />}
          {isReading ? "Reading..." : lastFilled ? "Try again" : "Fill with AI"}
        </Button>
      </div>

      {askBeforeReplacing && (
        <div className="space-y-2 border-t pt-2">
          <p className="text-sm">You've already written some of this. What should AI do?</p>
          <div className="flex flex-wrap gap-2">
            {hasEmptyField && (
              <Button type="button" size="sm" onClick={() => fill(true)}>Fill empty fields only</Button>
            )}
            <Button type="button" size="sm" variant="outline" onClick={() => fill(false)}>Replace everything</Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setAskBeforeReplacing(false)}>Cancel</Button>
          </div>
        </div>
      )}

      {problem && (
        <GeminiProblemNotice problem={problem}>
          {needsNewSettings &&
            (canChangeSettings ? (
              <Button type="button" size="sm" onClick={() => setSettingsOpen(true)}>
                {problem.code === "no_key" ? "Add API key" : problem.code === "bad_model" ? "Change model" : "Change API key"}
              </Button>
            ) : (
              <p>Ask a super admin to do this on the Settings page.</p>
            ))}
        </GeminiProblemNotice>
      )}

      <GeminiSettingsDialog open={settingsOpen} onOpenChange={setSettingsOpen} onSaved={() => setProblem(null)} />
    </div>
  );
}
