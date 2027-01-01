// Hand-written API binding for the AI-written newsletter details -- same
// reasoning as src/lib/newsletterEditApi.ts.
import { ApiError, customFetch } from "@/lib/api-client/custom-fetch";
import type { GeminiProblem } from "@/lib/geminiSettingsApi";

export interface NewsletterDetails {
  title: string;
  topic: string;
  description: string;
}

export interface NewsletterSuggestion extends NewsletterDetails {
  /** The Gemini model that wrote it. */
  model: string;
  /** The chosen model, if it was busy or at its limit and a backup wrote this. */
  unavailableModel: string | null;
}

export function generateNewsletterDetails(pdf: File, signal: AbortSignal): Promise<NewsletterSuggestion> {
  const formData = new FormData();
  formData.append("pdf", pdf);
  return customFetch<NewsletterSuggestion>("/api/newsletters/ai-details", { method: "POST", body: formData, signal });
}

export function describeNewsletterAiError(err: unknown): GeminiProblem {
  if (err instanceof ApiError) {
    // Sent by Vercel itself, before the request reaches the app.
    if (err.status === 413) {
      return { error: "This PDF is too large.", help: "Compress it to under 4.5 MB and try again." };
    }
    const problem = err.data as GeminiProblem | null;
    if (typeof problem?.error === "string") return problem;
  }
  return { error: "Couldn't reach the server.", help: "Check your connection and try again, or fill in the details yourself." };
}
