// Hand-written API bindings for editing an uploaded newsletter and viewing
// its PDF -- same reasoning as src/lib/newsletterTrashApi.ts: no OpenAPI
// codegen pipeline is wired up for hand-added features in this flat project,
// so this reuses the generated client's customFetch directly.
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { customFetch } from "@/lib/api-client/custom-fetch";

export interface UpdateNewsletterInput {
  title: string;
  topic: string;
  description: string;
  themeId?: number; // omit to keep the design frozen at upload time
  pdf?: File; // omit to keep the current PDF
}

export function useUpdateNewsletter() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: number; data: UpdateNewsletterInput }) => {
      const formData = new FormData();
      formData.append("title", data.title);
      formData.append("topic", data.topic);
      formData.append("description", data.description);
      if (data.themeId != null) formData.append("themeId", String(data.themeId));
      if (data.pdf) formData.append("pdf", data.pdf);

      return customFetch<{ message: string; changed: string[] }>(`/api/newsletters/${id}`, {
        method: "PATCH",
        body: formData,
      });
    },
    // The title/topic show up in the list, detail, scheduled list and email
    // preview, all of which are keyed under this prefix.
    onSuccess: () =>
      queryClient.invalidateQueries({
        predicate: ({ queryKey }) =>
          typeof queryKey[0] === "string" && queryKey[0].startsWith("/api/newsletters"),
      }),
  });
}

export function newsletterPdfUrl(id: number, options?: { download?: boolean }): string {
  return `/api/newsletters/${id}/pdf${options?.download ? "?download=1" : ""}`;
}
