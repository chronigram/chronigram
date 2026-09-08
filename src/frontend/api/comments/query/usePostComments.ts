import { infiniteQueryOptions, useInfiniteQuery } from "@tanstack/react-query";

import { api } from "@/frontend/api/eden";

export function postCommentsKey(postId: string) {
  return ["comments", "post", postId] as const;
}

export function postCommentsOptions(postId: string) {
  return infiniteQueryOptions({
    queryKey: postCommentsKey(postId),
    refetchOnWindowFocus: false,
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam }) => {
      const { data, error } = await api.comments.get({
        query: pageParam
          ? { post: postId, cursor: pageParam }
          : { post: postId }
      });
      if (error) throw error;
      return data;
    },
    getNextPageParam: lastPage => lastPage.nextCursor
  });
}

export function usePostComments(postId: string) {
  return useInfiniteQuery(postCommentsOptions(postId));
}
