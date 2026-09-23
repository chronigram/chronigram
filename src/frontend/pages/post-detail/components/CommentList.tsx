import { useState } from "react";

import { userIsAdmin } from "@/frontend/api/auth";
import { useDeleteComment } from "@/frontend/api/comments/mutation/useDeleteComment";
import { usePostComments } from "@/frontend/api/comments/query/usePostComments";
import { useUser } from "@/frontend/api/users/query/useUser";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle
} from "@/frontend/components/ui/alert-dialog";
import { Button, buttonVariants } from "@/frontend/components/ui/button";
import { useInfiniteScroll } from "@/frontend/hooks/useInfiniteScroll";
import { apiErrorMessage } from "@/frontend/lib/api-error";

import { CommentRow } from "./CommentRow";
import { ReplyRow } from "./ReplyRow";

export function CommentList({
  postId,
  onReply
}: {
  postId: string;
  onReply: (target: { commentId: string; username: string }) => void;
}) {
  const comments = usePostComments(postId);
  const deleteComment = useDeleteComment(postId);
  const { data: user } = useUser();

  const [deletingCommentId, setDeletingCommentId] = useState<string | null>(
    null
  );
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const sentinelRef = useInfiniteScroll(comments);
  const items = comments.data?.pages.flatMap(page => page.items) ?? [];

  const currentUserId = user?.id;
  const isAdmin = userIsAdmin(user);

  async function onConfirmDelete() {
    if (!deletingCommentId) return;
    setDeleteError(null);
    try {
      await deleteComment.mutateAsync(deletingCommentId);
      setDeletingCommentId(null);
    } catch (error) {
      setDeleteError(apiErrorMessage(error, "Failed to delete comment."));
    }
  }

  if (comments.isPending) {
    return <p className="text-sm text-muted-foreground">Loading comments…</p>;
  }

  if (comments.isError) {
    return (
      <div className="flex flex-col items-center gap-3 py-4 text-center">
        <p className="text-sm text-muted-foreground">
          Couldn&rsquo;t load comments
        </p>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => comments.refetch()}
        >
          Try again
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {items.length === 0 ? (
        <p className="text-sm text-muted-foreground">No comments yet</p>
      ) : (
        <>
          <ul className="flex flex-col gap-4">
            {items.map(comment => (
              <li key={comment.id} data-comment-id={comment.id}>
                {comment.deletedAt ? (
                  <div className="py-1 text-sm italic text-muted-foreground">
                    Comment deleted
                  </div>
                ) : (
                  <CommentRow
                    comment={comment}
                    currentUserId={currentUserId}
                    isAdmin={isAdmin}
                    onReply={onReply}
                    onDelete={setDeletingCommentId}
                  />
                )}
                {comment.replies.length > 0 && (
                  <ul className="mt-3 ml-7 flex flex-col gap-3 border-l pl-3">
                    {comment.replies.map(reply => (
                      <li key={reply.id} data-comment-id={reply.id}>
                        <ReplyRow
                          reply={reply}
                          root={comment}
                          currentUserId={currentUserId}
                          isAdmin={isAdmin}
                          onReply={onReply}
                          onDelete={setDeletingCommentId}
                        />
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
          <div ref={sentinelRef} aria-hidden="true" className="h-px" />
          {comments.isFetchingNextPage && (
            <p className="py-1 text-center text-xs text-muted-foreground">
              Loading more…
            </p>
          )}
        </>
      )}

      <AlertDialog
        open={deletingCommentId !== null}
        onOpenChange={open => {
          if (!open) {
            setDeletingCommentId(null);
            setDeleteError(null);
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete comment?</AlertDialogTitle>
            <AlertDialogDescription>
              {(() => {
                const targetComment = items.find(
                  item => item.id === deletingCommentId
                );
                const replyCount = targetComment?.replyCount ?? 0;
                if (replyCount > 0) {
                  const replyText =
                    replyCount === 1
                      ? "the reply"
                      : `the ${replyCount} replies`;
                  return `This comment will be removed, but ${replyText} will stay so the conversation isn't lost.`;
                }
                return "This will permanently remove this comment from the post.";
              })()}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {deleteError && (
            <p role="alert" className="text-sm text-destructive">
              {deleteError}
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className={buttonVariants({ variant: "destructive" })}
              disabled={deleteComment.isPending}
              onClick={e => {
                e.preventDefault();
                onConfirmDelete();
              }}
            >
              {deleteComment.isPending ? "Deleting…" : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
