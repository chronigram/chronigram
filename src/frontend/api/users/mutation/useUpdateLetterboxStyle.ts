import { useMutation, useQueryClient } from "@tanstack/react-query";

import { api } from "@/frontend/api/eden";
import type { LetterboxStyle } from "@/shared/media";

import { userOptions } from "../query/useUser";

export function useUpdateLetterboxStyle() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (letterboxStyle: LetterboxStyle) => {
      const { data, error } = await api.users.patch({ letterboxStyle });
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: userOptions.queryKey });
    }
  });
}
