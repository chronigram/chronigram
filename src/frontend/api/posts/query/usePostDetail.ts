import { queryOptions, useQuery } from "@tanstack/react-query";

import { api } from "@/frontend/api/eden";

export function postDetailOptions(postId: string) {
  return queryOptions({
    queryKey: ["posts", "detail", postId],
    queryFn: async () => {
      const { data, error } = await api.posts({ id: postId }).get();
      if (error) {
        if (error.status === 404) return null;
        throw error;
      }
      return data;
    }
  });
}

export function usePostDetail(postId: string) {
  return useQuery(postDetailOptions(postId));
}
