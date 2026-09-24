import { useState } from "react";

import type { CommentView } from "@/backend/modules/comments/model";
import { userIsAdmin } from "@/frontend/api/auth";
import { useDeleteComment } from "@/frontend/api/comments/mutation/useDeleteComment";
import { usePostComments } from "@/frontend/api/comments/query/usePostComments";
import { useUser } from "@/frontend/api/users/query/useUser";
import { useInfiniteScroll } from "@/frontend/hooks/useInfiniteScroll";
import { apiErrorMessage } from "@/frontend/lib/api-error";

export function deleteConfirmationText(
  comment: CommentView | undefined
): string {
  const replyCount = comment?.replyCount ?? 0;
  if (replyCount > 0) {
    const replyText =
      replyCount === 1 ? "the reply" : `the ${replyCount} replies`;
    return `This comment will be removed, but ${replyText} will stay so the conversation isn't lost.`;
  }
  return "This will permanently remove this comment from the post.";
}

export function useCommentList(postId: string) {
  const comments = usePostComments(postId);
  const deleteComment = useDeleteComment(postId);
  const { data: user } = useUser();

  const [deletingComment, setDeletingComment] = useState<{
    id: string;
    parentId: string | null;
  } | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const sentinelRef = useInfiniteScroll(comments);
  const items = comments.data?.pages.flatMap(page => page.items) ?? [];

  const currentUserId = user?.id;
  const isAdmin = userIsAdmin(user);

  async function confirmDelete() {
    if (!deletingComment) return;
    setDeleteError(null);
    try {
      await deleteComment.mutateAsync(deletingComment);
      setDeletingComment(null);
    } catch (error) {
      setDeleteError(apiErrorMessage(error, "Failed to delete comment."));
    }
  }

  function dismissDelete() {
    setDeletingComment(null);
    setDeleteError(null);
  }

  const deleteTarget = deletingComment
    ? items.find(item => item.id === deletingComment.id)
    : undefined;

  return {
    items,
    currentUserId,
    isAdmin,
    sentinelRef,
    isPending: comments.isPending,
    isError: comments.isError,
    refetch: comments.refetch,
    isFetchingNextPage: comments.isFetchingNextPage,
    deletingComment,
    requestDelete: setDeletingComment,
    confirmDelete,
    dismissDelete,
    isDeleting: deleteComment.isPending,
    deleteError,
    deleteDescription: deleteConfirmationText(deleteTarget)
  };
}
