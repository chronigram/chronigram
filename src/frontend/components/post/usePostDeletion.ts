import { useState } from "react";

import { useDeletePost } from "@/frontend/api/posts/mutation/useDeletePost";
import { useUser } from "@/frontend/api/users/query/useUser";
import { apiErrorMessage } from "@/frontend/lib/api-error";
import { isOwnProfile } from "@/frontend/lib/user";

export function usePostDeletion(
  post: { id: string; author: { id: string } },
  onDeleted?: () => void
) {
  const { data: me } = useUser();
  const canDelete = isOwnProfile(me?.id, post.author.id);
  const deletePost = useDeletePost();

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  function requestDelete() {
    setDeleteError(null);
    setConfirmOpen(true);
  }

  function dismissDelete() {
    setConfirmOpen(false);
    setDeleteError(null);
  }

  async function confirmDelete() {
    setDeleteError(null);
    try {
      await deletePost.mutateAsync(post.id);
      setConfirmOpen(false);
      onDeleted?.();
    } catch (error) {
      setDeleteError(apiErrorMessage(error, "Failed to delete post."));
    }
  }

  return {
    canDelete,
    confirmOpen,
    deleteError,
    isDeleting: deletePost.isPending,
    requestDelete,
    confirmDelete,
    dismissDelete
  };
}
