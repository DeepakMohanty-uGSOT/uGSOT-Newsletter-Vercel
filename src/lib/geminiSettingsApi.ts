// Hand-written API bindings for the Gemini key and model -- same reasoning as
// src/lib/auditLogApi: there's no OpenAPI codegen in this project.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { customFetch } from "@/lib/api-client/custom-fetch";

/** The models offered by name. Any other one can be typed in. */
export const GEMINI_MODELS = [
  { id: "gemini-3.6-flash", name: "Gemini 3.6 Flash", note: "Default" },
  { id: "gemini-3.8-flash", name: "Gemini 3.8 Flash", note: "Newer" },
  { id: "gemini-3.5-flash-lite", name: "Gemini 3.5 Flash-Lite", note: "Simpler, costs less" },
  { id: "gemini-3.1-flash-lite", name: "Gemini 3.1 Flash-Lite", note: "Simpler, costs least" },
];

export function geminiModelName(id: string): string {
  return GEMINI_MODELS.find((model) => model.id === id)?.name ?? id;
}

/** Why Gemini couldn't be used: what happened, and what to do about it. */
export interface GeminiProblem {
  error: string;
  help?: string;
  /** See GeminiErrorCode in api/_server/lib/gemini.ts. */
  code?: string;
}

export interface GeminiSettings {
  /** Where the key is from: "saved" on the Settings page, "server" for GEMINI_API_KEY, or null if there's none. */
  source: "saved" | "server" | null;
  keyEnding: string | null;
  updatedAt: string | null;
  updatedByAdminEmail: string | null;
  model: string;
}

interface GeminiCheck {
  /** Set if Gemini can't be used right now. */
  problem: GeminiProblem | null;
  /** Set if the chosen model is busy or at its limit, and this one answered instead. */
  backupModel: string | null;
}

export function describeBackup(model: string, backupModel: string): string {
  return `${geminiModelName(model)} is busy or at its limit right now. Until it's back, ${geminiModelName(backupModel)} is used instead.`;
}

const QUERY_KEY = ["/api/settings/gemini"] as const;

export function useGeminiSettings(enabled: boolean) {
  return useQuery({
    queryKey: QUERY_KEY,
    queryFn: () => customFetch<GeminiSettings>("/api/settings/gemini", { method: "GET" }),
    enabled,
  });
}

/** Tries the key and model with Google, then saves them. Without `apiKey`, the current key stays. */
export function useSaveGeminiSettings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (changes: { apiKey?: string; model: string }) =>
      customFetch<GeminiCheck & { settings: GeminiSettings }>("/api/settings/gemini", {
        method: "PUT",
        body: JSON.stringify(changes),
      }),
    onSuccess: ({ settings }) => queryClient.setQueryData(QUERY_KEY, settings),
  });
}

export function useCheckGemini() {
  return useMutation({
    mutationFn: () => customFetch<GeminiCheck>("/api/settings/gemini/check", { method: "POST" }),
  });
}
