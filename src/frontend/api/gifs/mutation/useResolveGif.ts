import { useMutation } from "@tanstack/react-query";

import { api } from "@/frontend/api/eden";

export function useResolveGif() {
  return useMutation({
    mutationFn: async ({
      url,
      signal
    }: {
      url: string;
      signal?: AbortSignal;
    }) => {
      const { data, error } = await api.gifs.resolve.post(
        { url },
        { fetch: { signal } }
      );
      if (error) throw error;
      return data;
    }
  });
}
