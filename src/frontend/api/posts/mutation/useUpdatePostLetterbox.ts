import { useMutation, useQueryClient } from "@tanstack/react-query";

import { api } from "@/frontend/api/eden";
import type { LetterboxStyle } from "@/shared/media";

export function useUpdatePostLetterbox() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      postId,
      letterboxStyle
    }: {
      postId: string;
      letterboxStyle: LetterboxStyle;
    }) => {
      const { data, error } = await api
        .posts({ id: postId })
        .patch({ letterboxStyle });
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["posts"] });
      qc.invalidateQueries({ queryKey: ["search"] });
    }
  });
}
