// Hand-written API bindings for the employee report -- same reasoning as
// src/lib/auditLogApi: there's no OpenAPI codegen in this project, so this
// reuses the generated client's customFetch directly.
import { useQuery } from "@tanstack/react-query";
import { ApiError, customFetch } from "@/lib/api-client/custom-fetch";

export type DeliveryStatus = "sent" | "failed" | "pending";

export interface EmployeeReportSend {
  id: number;
  newsletterId: number;
  title: string;
  topic: string;
  newsletterDeleted: boolean;
  status: DeliveryStatus;
  sentAt: string;
  isRepeat: boolean;
  errorMessage: string | null;
  /** Null if this email's opens weren't tracked. */
  opens: { firstOpenedAt: string | null; lastOpenedAt: string | null; openCount: number } | null;
}

export interface EmployeeReportOpened {
  newsletterId: number;
  title: string;
  topic: string;
  newsletterDeleted: boolean;
  firstOpenedAt: string;
  lastOpenedAt: string;
  openCount: number;
}

export interface EmployeeReportMissed {
  newsletterId: number;
  title: string;
  topic: string;
  date: string;
  reason: "failed" | "pending" | "before_added" | "not_included";
}

export interface EmployeeReport {
  employee: { id: number; employeeName: string; employeeEmail: string; createdAt: string };
  summary: {
    newslettersReceived: number;
    newslettersSentOut: number;
    emailsSent: number;
    repeatEmails: number;
    emailsFailed: number;
    emailsPending: number;
    deliveryRate: number | null;
    firstReceivedAt: string | null;
    lastReceivedAt: string | null;
    newslettersTracked: number;
    newslettersOpened: number;
  };
  history: EmployeeReportSend[];
  /** One entry per newsletter, however many of its emails they opened. Latest first. */
  opened: EmployeeReportOpened[];
  notReceived: EmployeeReportMissed[];
  scheduled: { newsletterId: number; title: string; topic: string; scheduledAt: string }[];
}

const isClientError = (err: unknown) => err instanceof ApiError && err.status >= 400 && err.status < 500;

// Starts with "/api/employees" so editing an employee refreshes it too.
export function useEmployeeReport(id: number) {
  return useQuery({
    queryKey: ["/api/employees", id, "report"],
    queryFn: () => customFetch<EmployeeReport>(`/api/employees/${id}/report`, { method: "GET" }),
    enabled: id > 0,
    // Asking again won't make a missing employee appear.
    retry: (failures, err) => !isClientError(err) && failures < 2,
  });
}

export function employeeReportDownloadUrl(id: number): string {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return `/api/employees/${id}/report/export?tz=${encodeURIComponent(tz)}`;
}
