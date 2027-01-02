// Hand-written API bindings for the opens report -- same reasoning as
// src/lib/auditLogApi: there's no OpenAPI codegen in this project.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { customFetch } from "@/lib/api-client/custom-fetch";
import type { SendResult } from "@/lib/api-client";

export type OpenStatus = "opened" | "not_opened" | "not_tracked";

export interface PersonOpens {
  email: string;
  /** Null, like employeeId, if they're no longer on the employee list. */
  name: string | null;
  employeeId: number | null;
  status: OpenStatus;
  emailsSent: number;
  lastSentAt: string;
  firstOpenedAt: string | null;
  lastOpenedAt: string | null;
  openCount: number;
}

export interface NewsletterOpens {
  /** False until sql/create_email_opens.sql has been run on the database. */
  trackingReady: boolean;
  summary: {
    sentTo: number;
    opened: number;
    notOpened: number;
    notTracked: number;
    /** Of the people whose email could be tracked. Null if there are none. */
    openRate: number | null;
  };
  people: PersonOpens[];
}

// Starts with "/api/newsletters" so that refreshing those refreshes this too.
export function useNewsletterOpens(id: number) {
  return useQuery({
    queryKey: ["/api/newsletters", id, "opens"],
    queryFn: () => customFetch<NewsletterOpens>(`/api/newsletters/${id}/opens`, { method: "GET" }),
    enabled: id > 0,
  });
}

export function opensDownloadUrl(id: number): string {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return `/api/newsletters/${id}/opens/export?tz=${encodeURIComponent(tz)}`;
}

/** Sends the newsletter again to everyone who hasn't opened it. */
export function useSendReminder(id: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () =>
      customFetch<SendResult>(`/api/newsletters/${id}/send`, {
        method: "POST",
        body: JSON.stringify({ onlyNotOpened: true }),
      }),
    // Even a failed request may have sent some of them.
    onSettled: () =>
      queryClient.invalidateQueries({
        predicate: ({ queryKey: [path] }) =>
          typeof path === "string" && (path.startsWith("/api/newsletters") || path.startsWith("/api/email-logs")),
      }),
  });
}
