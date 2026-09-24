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

import { CommentRow } from "./CommentRow";
import { ThreadReplies } from "./ThreadReplies";
import { useCommentList } from "../hooks/useCommentList";

export function CommentList({
  postId,
  onReply
}: {
  postId: string;
  onReply: (target: { commentId: string; username: string }) => void;
}) {
  const {
    items,
    currentUserId,
    isAdmin,
    sentinelRef,
    isPending,
    isError,
    refetch,
    isFetchingNextPage,
    deletingComment,
    requestDelete,
    confirmDelete,
    dismissDelete,
    isDeleting,
    deleteError,
    deleteDescription
  } = useCommentList(postId);

  if (isPending) {
    return <p className="text-sm text-muted-foreground">Loading comments…</p>;
  }

  if (isError) {
    return (
      <div className="flex flex-col items-center gap-3 py-4 text-center">
        <p className="text-sm text-muted-foreground">
          Couldn&rsquo;t load comments
        </p>
        <Button variant="secondary" size="sm" onClick={() => refetch()}>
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
                    onDelete={requestDelete}
                  />
                )}
                <ThreadReplies
                  root={comment}
                  currentUserId={currentUserId}
                  isAdmin={isAdmin}
                  onReply={onReply}
                  onDelete={requestDelete}
                />
              </li>
            ))}
          </ul>
          <div ref={sentinelRef} aria-hidden="true" className="h-px" />
          {isFetchingNextPage && (
            <p className="py-1 text-center text-xs text-muted-foreground">
              Loading more…
            </p>
          )}
        </>
      )}

      <AlertDialog
        open={deletingComment !== null}
        onOpenChange={open => {
          if (!open) {
            dismissDelete();
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete comment?</AlertDialogTitle>
            <AlertDialogDescription>{deleteDescription}</AlertDialogDescription>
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
              disabled={isDeleting}
              onClick={e => {
                e.preventDefault();
                confirmDelete();
              }}
            >
              {isDeleting ? "Deleting…" : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
