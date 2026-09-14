// Hand-written API bindings for the newsletter scheduled-send feature --
// same reasoning as src/lib/newsletterTrashApi.ts: no OpenAPI codegen
// pipeline is wired up for hand-added features in this flat project, so
// this reuses the generated client's customFetch directly.
import { useMutation, useQuery } from "@tanstack/react-query";
import { customFetch } from "@/lib/api-client/custom-fetch";

export interface ScheduledNewsletter {
  id: number;
  title: string;
  topic: string;
  scheduledAt: string;
  scheduledByAdminEmail: string | null;
  recipientCount: number | null; // null means "all employees at send time"
}

export interface ListScheduledNewslettersResponse {
  newsletters: ScheduledNewsletter[];
  total: number;
  page: number;
  pageSize: number;
}

export function getListScheduledNewslettersQueryKey(page: number) {
  return ["/api/newsletters/scheduled", page] as const;
}

export function useListScheduledNewsletters(page: number, enabled: boolean) {
  return useQuery({
    queryKey: getListScheduledNewslettersQueryKey(page),
    queryFn: () =>
      customFetch<ListScheduledNewslettersResponse>(`/api/newsletters/scheduled?page=${page}&pageSize=20`, {
        method: "GET",
      }),
    enabled,
  });
}

export interface ScheduleNewsletterInput {
  scheduledAt: string; // ISO 8601
  emails?: string[]; // omit/empty = all employees at send time
}

export function useScheduleNewsletter() {
  return useMutation({
    mutationFn: ({ id, data }: { id: number; data: ScheduleNewsletterInput }) =>
      customFetch<{ message: string; scheduledAt: string }>(`/api/newsletters/${id}/schedule`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      }),
  });
}

export function useCancelScheduledNewsletter() {
  return useMutation({
    mutationFn: (id: number) =>
      customFetch<{ message: string }>(`/api/newsletters/${id}/schedule/cancel`, { method: "POST" }),
  });
}
