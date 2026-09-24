import { useMutation, useQueryClient } from "@tanstack/react-query";

import { postCommentsKey } from "@/frontend/api/comments/query/usePostComments";
import { repliesKey } from "@/frontend/api/comments/query/useThreadReplies";
import { api } from "@/frontend/api/eden";

export function useDeleteComment(postId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { id: string; parentId: string | null }) => {
      const { data, error } = await api
        .comments({ commentId: input.id })
        .delete();
      if (error) throw error;
      return data;
    },
    onSuccess: (_data, input) => {
      qc.invalidateQueries({ queryKey: postCommentsKey(postId) });
      qc.invalidateQueries({
        queryKey: repliesKey(input.parentId ?? input.id)
      });
    }
  });
}
