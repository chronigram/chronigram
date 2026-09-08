import { useMutation, useQueryClient } from "@tanstack/react-query";

import { postCommentsKey } from "@/frontend/api/comments/query/usePostComments";
import { api } from "@/frontend/api/eden";

import { applyCreatedComment } from "./applyCreatedComment";

export function useCreateComment(postId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: string) => {
      const { data, error } = await api.comments.post({ postId, body });
      if (error) throw error;
      return data;
    },
    onSuccess: comment => {
      applyCreatedComment(qc, postCommentsKey(postId), comment);
    }
  });
}
