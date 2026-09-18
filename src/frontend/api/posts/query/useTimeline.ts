import { infiniteQueryOptions, useInfiniteQuery } from "@tanstack/react-query";

import { api } from "@/frontend/api/eden";

export function timelineOptions() {
  return infiniteQueryOptions({
    queryKey: ["posts", "timeline"],
    staleTime: 30_000,
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam }) => {
      const { data, error } = await api.posts.timeline.get({
        query: pageParam ? { cursor: pageParam } : {}
      });
      if (error) throw error;
      return data;
    },
    getNextPageParam: lastPage => lastPage.nextCursor
  });
}

export function useTimeline() {
  return useInfiniteQuery(timelineOptions());
}
