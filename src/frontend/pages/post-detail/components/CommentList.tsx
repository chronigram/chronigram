import { useEffect } from "react";

import { Link } from "react-router";

import type { CommentView } from "@/backend/modules/comments/model";
import { usePostComments } from "@/frontend/api/comments/query/usePostComments";
import {
  Avatar,
  AvatarFallback,
  AvatarImage
} from "@/frontend/components/ui/avatar";
import { Button } from "@/frontend/components/ui/button";
import { useInView } from "@/frontend/hooks/useInView";
import { mediaUrl } from "@/frontend/lib/media";
import { formatRelativeTime, initials } from "@/frontend/lib/string";

export function CommentList({ postId }: { postId: string }) {
  const comments = usePostComments(postId);
  const [sentinelRef, sentinelInView] = useInView<HTMLDivElement>();
  const items = comments.data?.pages.flatMap(page => page.items) ?? [];
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = comments;

  useEffect(() => {
    if (sentinelInView && hasNextPage && !isFetchingNextPage) {
      fetchNextPage();
    }
  }, [sentinelInView, hasNextPage, isFetchingNextPage, fetchNextPage]);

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
              <li key={comment.id}>
                <CommentRow comment={comment} />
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
    </div>
  );
}

function CommentRow({ comment }: { comment: CommentView }) {
  const { author } = comment;

  return (
    <div className="flex gap-3">
      <Avatar>
        {author.avatar?.variants?.thumb && (
          <AvatarImage src={mediaUrl(author.avatar.variants.thumb)} />
        )}
        <AvatarFallback>{initials(author.name)}</AvatarFallback>
      </Avatar>
      <div className="min-w-0 flex-1">
        <p className="text-sm wrap-break-word">
          {author.username ? (
            <Link
              to={`/u/${author.username}`}
              className="font-semibold hover:underline"
            >
              {author.username}
            </Link>
          ) : (
            <span className="font-semibold">{author.name}</span>
          )}{" "}
          {comment.body}
        </p>
        <p className="mt-0.5 text-xs text-muted-foreground">
          {formatRelativeTime(comment.createdAt)}
        </p>
      </div>
    </div>
  );
}
