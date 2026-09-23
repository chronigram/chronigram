import { useMutation, useQueryClient } from "@tanstack/react-query";

import { postCommentsKey } from "@/frontend/api/comments/query/usePostComments";
import { api } from "@/frontend/api/eden";

export function useDeleteComment(postId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (commentId: string) => {
      const { data, error } = await api.comments({ commentId }).delete();
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: postCommentsKey(postId) });
    }
  });
}
