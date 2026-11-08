import { infiniteQueryOptions, useInfiniteQuery } from "@tanstack/react-query";

import type { CommentOrder } from "@/backend/modules/comments/model";
import { api } from "@/frontend/api/eden";

export function postCommentsKey(postId: string) {
  return ["comments", "post", postId] as const;
}

export function postCommentsOptions(
  postId: string,
  order: CommentOrder = "desc"
) {
  const queryKey =
    order === "asc"
      ? ([...postCommentsKey(postId), "asc"] as const)
      : postCommentsKey(postId);

  return infiniteQueryOptions({
    queryKey,
    refetchOnWindowFocus: false,
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam }) => {
      const { data, error } = await api.comments.get({
        query: {
          post: postId,
          ...(pageParam ? { cursor: pageParam } : {}),
          ...(order === "asc" ? { order } : {})
        }
      });
      if (error) throw error;
      return data;
    },
    getNextPageParam: lastPage => lastPage.nextCursor
  });
}

export function usePostComments(postId: string, order?: CommentOrder) {
  return useInfiniteQuery(postCommentsOptions(postId, order));
}
