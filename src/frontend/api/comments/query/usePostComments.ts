import { infiniteQueryOptions, useInfiniteQuery } from "@tanstack/react-query";

import { api } from "@/frontend/api/eden";

export function postCommentsOptions(postId: string) {
  return infiniteQueryOptions({
    queryKey: ["comments", "post", postId],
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
