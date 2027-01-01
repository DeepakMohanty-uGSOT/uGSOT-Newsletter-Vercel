import type { ReactNode } from "react";
import { AlertCircle, ExternalLink } from "lucide-react";
import type { GeminiProblem } from "@/lib/geminiSettingsApi";

const BILLING_CODES = ["no_credit", "billing_problem"];
const LIMIT_CODES = ["daily_limit", "limit_reached"];

/** Problems that a different key or model can solve. */
export const SETTINGS_PROBLEM_CODES = ["no_key", "bad_key", "bad_model", ...BILLING_CODES, ...LIMIT_CODES];

/** Says what went wrong with Gemini, what to do, and links to the right Google page. */
export function GeminiProblemNotice({ problem, children }: { problem: GeminiProblem; children?: ReactNode }) {
  const link = BILLING_CODES.includes(problem.code ?? "")
    ? { href: "https://aistudio.google.com/billing", label: "Add credit" }
    : LIMIT_CODES.includes(problem.code ?? "")
      ? { href: "https://aistudio.google.com/usage", label: "See your usage" }
      : null;

  return (
    <div role="alert" className="flex gap-2 rounded-md border border-destructive/50 bg-destructive/10 p-3 text-sm">
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
      <div className="min-w-0 space-y-2">
        <div>
          <p className="font-medium">{problem.error}</p>
          {problem.help && <p className="text-muted-foreground">{problem.help}</p>}
        </div>
        {(children || link) && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            {children}
            {link && (
              <a
                href={link.href}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-medium underline underline-offset-4"
              >
                {link.label}
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
