import { useState } from "react";
import { Loader2, RotateCcw, Sparkles } from "lucide-react";
import { GeminiProblemNotice, SETTINGS_PROBLEM_CODES } from "@/components/gemini/GeminiProblemNotice";
import { GeminiSettingsDialog } from "@/components/gemini/GeminiSettingsDialog";
import { Button } from "@/components/ui/button";
import { DETAIL_FIELDS, type AiFill } from "@/hooks/use-ai-fill";
import { getGetMeQueryKey, useGetMe } from "@/lib/api-client";
import { geminiModelName } from "@/lib/geminiSettingsApi";
import type { NewsletterDetails } from "@/lib/newsletterAiApi";

interface FillWithAiProps {
  /** The PDF chosen in the form; give this component a new `key` when it changes. */
  pdf: File | null;
  details: NewsletterDetails;
  ai: AiFill;
}

/** Reads the chosen PDF with AI and fills in the title, topic and description. */
export function FillWithAi({ pdf, details, ai }: FillWithAiProps) {
  const { isReading, problem, lastFilled, fill, clearProblem } = ai;
  const [askBeforeReplacing, setAskBeforeReplacing] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const { data: session } = useGetMe({ query: { queryKey: getGetMeQueryKey() } });
  const canChangeSettings = session?.role === "super_admin";
  const needsNewSettings = SETTINGS_PROBLEM_CODES.includes(problem?.code ?? "");

  const hasOwnText = DETAIL_FIELDS.some((f) => details[f].trim() && details[f] !== lastFilled?.[f]);
  const hasEmptyField = DETAIL_FIELDS.some((f) => !details[f].trim());

  const backupNote = lastFilled?.unavailableModel
    ? ` ${geminiModelName(lastFilled.unavailableModel)} wasn't available, so ${geminiModelName(lastFilled.model)} wrote this.`
    : "";

  const start = (onlyEmpty: boolean) => {
    setAskBeforeReplacing(false);
    void fill(onlyEmpty);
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
          onClick={() => (hasOwnText ? setAskBeforeReplacing(true) : start(false))}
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
              <Button type="button" size="sm" onClick={() => start(true)}>Fill empty fields only</Button>
            )}
            <Button type="button" size="sm" variant="outline" onClick={() => start(false)}>Replace everything</Button>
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

      <GeminiSettingsDialog open={settingsOpen} onOpenChange={setSettingsOpen} onSaved={clearProblem} />
    </div>
  );
}
