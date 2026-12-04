import { useMutation } from "@tanstack/react-query";

import { api } from "@/frontend/api/eden";

export function useUploadMedia() {
  return useMutation({
    mutationFn: async ({
      file,
      expectedUploaderId,
      signal
    }: {
      file: File;
      expectedUploaderId: string;
      signal?: AbortSignal;
    }) => {
      const { data, error } = await api.media.post(
        {
          file,
          expectedUploaderId
        },
        { fetch: { signal } }
      );
      if (error) throw error;
      return data;
    }
  });
}
