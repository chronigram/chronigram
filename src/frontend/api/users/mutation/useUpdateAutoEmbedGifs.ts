import { useMutation, useQueryClient } from "@tanstack/react-query";

import { api } from "@/frontend/api/eden";

import { userOptions } from "../query/useUser";

export function useUpdateAutoEmbedGifs() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (autoEmbedGifs: boolean) => {
      const { data, error } = await api.users.patch({ autoEmbedGifs });
      if (error) throw error;
      return data;
    },
    onMutate: async autoEmbedGifs => {
      await qc.cancelQueries({ queryKey: userOptions.queryKey });
      const previous = qc.getQueryData(userOptions.queryKey);
      qc.setQueryData(userOptions.queryKey, old =>
        old ? { ...old, autoEmbedGifs } : old
      );
      return { previous };
    },
    onError: (_error, _autoEmbedGifs, context) => {
      if (context?.previous) {
        qc.setQueryData(userOptions.queryKey, context.previous);
      }
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: userOptions.queryKey });
    }
  });
}
