import { useMutation } from "@tanstack/react-query";

import { api } from "@/frontend/api/eden";

export function useUploadMedia() {
  return useMutation({
    mutationFn: async ({
      file,
      expectedUploaderId
    }: {
      file: File;
      expectedUploaderId: string;
    }) => {
      const { data, error } = await api.media.post({
        file,
        expectedUploaderId
      });
      if (error) throw error;
      return data;
    }
  });
}
