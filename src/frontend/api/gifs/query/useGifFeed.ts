import { infiniteQueryOptions, useInfiniteQuery } from "@tanstack/react-query";

import { api } from "@/frontend/api/eden";

function gifFeedOptions(query: string, open: boolean) {
  const trimmed = query.trim();

  return infiniteQueryOptions({
    queryKey: ["gifs", "feed", trimmed],
    enabled: open,
    staleTime: 2 * 60_000,
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam, signal }) => {
      const cursor = pageParam ? { cursor: pageParam } : {};
      const { data, error } = trimmed
        ? await api.gifs.search.get({
            query: { q: trimmed, ...cursor },
            fetch: { signal }
          })
        : await api.gifs.trending.get({
            query: cursor,
            fetch: { signal }
          });
      if (error) throw error;
      return data;
    },
    getNextPageParam: page => page.nextCursor ?? undefined
  });
}

export function useGifFeed(query: string, open: boolean) {
  return useInfiniteQuery(gifFeedOptions(query, open));
}
