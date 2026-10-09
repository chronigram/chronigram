import { useMutation, useQueryClient } from "@tanstack/react-query";

import { postCommentsKey } from "@/frontend/api/comments/query/usePostComments";
import { api } from "@/frontend/api/eden";

import { applyCreatedComment } from "./applyCreatedComment";

export function useCreateComment(postId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      body?: string;
      parentId?: string;
      mediaId?: string;
    }) => {
      const { data, error } = await api.comments.post({
        postId,
        ...(input.body !== undefined ? { body: input.body } : {}),
        ...(input.parentId ? { parentId: input.parentId } : {}),
        ...(input.mediaId ? { mediaId: input.mediaId } : {})
      });
      if (error) throw error;
      return data;
    },
    onSuccess: comment => {
      applyCreatedComment(qc, postCommentsKey(postId), comment);
    }
  });
}
