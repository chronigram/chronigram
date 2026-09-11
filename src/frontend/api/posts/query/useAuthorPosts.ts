import { infiniteQueryOptions, useInfiniteQuery } from "@tanstack/react-query";

import { api } from "@/frontend/api/eden";

export function authorPostsOptions(username: string) {
  return infiniteQueryOptions({
    queryKey: ["posts", "author", username],
    // Staggered dual observers on this key, without a staleTime the grid's mount refetches page 1.
    staleTime: 30_000,
    refetchOnWindowFocus: false,
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam }) => {
      const { data, error } = await api.posts.get({
        query: pageParam
          ? { author: username, cursor: pageParam }
          : { author: username }
      });
      if (error) throw error;
      return data;
    },
    getNextPageParam: lastPage => lastPage.nextCursor
  });
}

export function useAuthorPosts(username: string) {
  return useInfiniteQuery(authorPostsOptions(username));
}
