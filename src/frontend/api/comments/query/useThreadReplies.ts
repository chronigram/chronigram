import { infiniteQueryOptions, useInfiniteQuery } from "@tanstack/react-query";

import { api } from "@/frontend/api/eden";

export const REPLIES_PAGE_SIZE = 5;

export function repliesKey(rootId: string) {
  return ["comments", "replies", rootId] as const;
}

export async function fetchRepliesPage(
  rootId: string,
  cursor?: string,
  limit = REPLIES_PAGE_SIZE
) {
  const { data, error } = await api.comments.replies.get({
    query: cursor
      ? { parent: rootId, cursor, limit }
      : { parent: rootId, limit }
  });
  if (error) throw error;
  return data;
}

export function repliesOptions(rootId: string, enabled = true) {
  return infiniteQueryOptions({
    queryKey: repliesKey(rootId),
    enabled,
    refetchOnWindowFocus: false,
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam }) =>
      fetchRepliesPage(rootId, pageParam, REPLIES_PAGE_SIZE),
    getNextPageParam: lastPage => lastPage.nextCursor
  });
}

export function useThreadReplies(rootId: string, enabled = true) {
  return useInfiniteQuery(repliesOptions(rootId, enabled));
}
