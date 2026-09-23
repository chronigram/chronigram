import { useCallback, useEffect, useRef, useState } from "react";

import { Link, useParams } from "react-router";

import type { CommentView } from "@/backend/modules/comments/model";
import { usePostDetail } from "@/frontend/api/posts/query/usePostDetail";
import { PageHeader } from "@/frontend/components/layout/PageHeader";
import { PageLayout } from "@/frontend/components/layout/PageLayout";
import {
  Avatar,
  AvatarFallback,
  AvatarImage
} from "@/frontend/components/ui/avatar";
import { Button } from "@/frontend/components/ui/button";
import { Skeleton } from "@/frontend/components/ui/skeleton";
import { useInView } from "@/frontend/hooks/useInView";
import { formatRelativeTime } from "@/frontend/lib/date";
import { mediaUrl } from "@/frontend/lib/media";
import { initials } from "@/frontend/lib/string";

import {
  CommentComposer,
  type ReplyTarget
} from "./components/CommentComposer";
import { CommentList } from "./components/CommentList";
import { MediaCarousel } from "./components/MediaCarousel";
import { PostedCommentsAck } from "./components/PostedCommentsAck";

export function PostDetailPage() {
  const { postId = "" } = useParams();
  const { data: post, isPending, error, refetch } = usePostDetail(postId);

  const [replyTarget, setReplyTarget] = useState<ReplyTarget | null>(null);
  const [scrollToReplyId, setScrollToReplyId] = useState<string | null>(null);
  const [unacked, setUnacked] = useState<CommentView[]>([]);
  const [topSentinelRef, topInView] = useInView<HTMLDivElement>();
  const topEl = useRef<HTMLDivElement | null>(null);

  const setTopSentinel = useCallback(
    (node: HTMLDivElement | null) => {
      topEl.current = node;
      topSentinelRef(node);
    },
    [topSentinelRef]
  );

  function handlePosted(comment: CommentView) {
    if (comment.parentId) {
      setScrollToReplyId(comment.id);
      return;
    }
    if (topInView) return;
    setUnacked(prev => [...prev, comment]);
  }

  useEffect(() => {
    if (!scrollToReplyId) return;
    const el = document.querySelector(`[data-comment-id="${scrollToReplyId}"]`);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "nearest" });
      setScrollToReplyId(null);
    }
  }, [scrollToReplyId]);

  useEffect(() => {
    if (topInView) {
      setUnacked(prev => (prev.length > 0 ? [] : prev));
    }
  }, [topInView]);

  function viewAtTop() {
    setUnacked([]);
    topEl.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  if (isPending) {
    return (
      <PageLayout header={<PageHeader title="Post" showBackButton />}>
        <PostDetailSkeleton />
      </PageLayout>
    );
  }

  if (error) {
    return (
      <PageLayout header={<PageHeader title="Post" showBackButton />}>
        <div className="flex w-full flex-col items-center gap-3 py-16 text-center">
          <p className="text-lg font-medium">Couldn&rsquo;t load this post</p>
          <Button variant="secondary" size="sm" onClick={() => refetch()}>
            Try again
          </Button>
        </div>
      </PageLayout>
    );
  }

  if (!post) {
    return (
      <PageLayout header={<PageHeader title="Post" showBackButton />}>
        <div className="flex w-full flex-col items-center gap-3 py-16 text-center">
          <p className="text-lg font-medium">Post not found</p>
          <p className="text-sm text-muted-foreground">
            It may have been deleted.
          </p>
        </div>
      </PageLayout>
    );
  }

  return (
    <PageLayout header={<PageHeader title="Post" showBackButton />}>
      <article className="grid w-full overflow-hidden rounded-xl border bg-card md:h-[calc(100svh-201px)] md:grid-cols-[minmax(0,1fr)_400px] md:grid-rows-[minmax(0,1fr)]">
        <MediaCarousel key={post.id} media={post.media} />

        <div className="flex min-h-0 flex-col border-t md:border-t-0 md:border-l">
          <div className="flex items-center gap-3 px-4 py-3">
            <Avatar>
              {post.author.avatar?.variants?.thumb && (
                <AvatarImage
                  src={mediaUrl(post.author.avatar.variants.thumb)}
                />
              )}
              <AvatarFallback>{initials(post.author.name)}</AvatarFallback>
            </Avatar>
            <div className="min-w-0 flex-1">
              {post.author.username ? (
                <Link
                  to={`/u/${post.author.username}`}
                  className="text-sm font-semibold hover:underline"
                >
                  {post.author.username}
                </Link>
              ) : (
                <p className="text-sm font-semibold">{post.author.name}</p>
              )}
              <p className="text-xs text-muted-foreground">
                {formatRelativeTime(post.createdAt)}
              </p>
            </div>
          </div>

          {post.caption && (
            <div className="px-4 py-4 md:max-h-40 md:overflow-y-auto">
              <p className="text-sm whitespace-pre-wrap wrap-break-word">
                {post.caption}
              </p>
            </div>
          )}

          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-4 py-4 scrollbar-none [&::-webkit-scrollbar]:hidden">
            <div ref={setTopSentinel} aria-hidden="true" className="h-px" />
            <CommentList postId={post.id} onReply={setReplyTarget} />
          </div>

          <div className="px-4 py-3">
            <PostedCommentsAck comments={unacked} onViewAtTop={viewAtTop} />
            <CommentComposer
              postId={post.id}
              replyTarget={replyTarget}
              onClearReply={() => setReplyTarget(null)}
              onPosted={handlePosted}
            />
          </div>
        </div>
      </article>
    </PageLayout>
  );
}

function PostDetailSkeleton() {
  return (
    <div className="grid w-full overflow-hidden rounded-xl border bg-card md:h-[calc(100svh-201px)] md:grid-cols-[minmax(0,1fr)_400px] md:grid-rows-[minmax(0,1fr)]">
      <Skeleton className="aspect-square w-full rounded-none" />
      <div className="flex flex-col border-t md:border-t-0 md:border-l">
        <div className="flex items-center gap-3 px-4 py-3">
          <Skeleton className="size-8 rounded-full" />
          <div className="flex flex-col gap-1.5">
            <Skeleton className="h-3.5 w-24" />
            <Skeleton className="h-3 w-12" />
          </div>
        </div>
        <div className="flex flex-1 flex-col gap-3 px-4 py-4">
          <Skeleton className="h-4 w-3/4" />
          <Skeleton className="h-4 w-1/2" />
        </div>
        <div className="flex items-center gap-2 px-4 py-3">
          <Skeleton className="h-10 min-w-0 flex-1 rounded-md" />
          <Skeleton className="h-10 w-20 shrink-0 rounded-md" />
        </div>
      </div>
    </div>
  );
}
