import { queryOptions, useQuery } from "@tanstack/react-query";

import { api } from "@/frontend/api/eden";

export const gifConfigOptions = queryOptions({
  queryKey: ["gifs", "config"],
  staleTime: 5 * 60_000,
  queryFn: async () => {
    const { data, error } = await api.gifs.config.get();
    if (error) throw error;
    return data;
  }
});

export function useGifConfig() {
  return useQuery(gifConfigOptions);
}
