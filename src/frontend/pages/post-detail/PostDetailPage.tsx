import { useState } from "react";

import { cn } from "cn";
import { UnfoldVertical } from "lucide-react";
import { Link, useNavigate, useParams } from "react-router";

import { usePostComments } from "@/frontend/api/comments/query/usePostComments";
import { usePostDetail } from "@/frontend/api/posts/query/usePostDetail";
import { CommentComposer } from "@/frontend/components/comment-composer/CommentComposer";
import { executeBackNavigation } from "@/frontend/components/layout/back-navigation";
import { PageHeader } from "@/frontend/components/layout/PageHeader";
import { PageLayout } from "@/frontend/components/layout/PageLayout";
import { PostMenu } from "@/frontend/components/post/PostMenu";
import { ReactionChips } from "@/frontend/components/reactions/ReactionChips";
import {
  Avatar,
  AvatarFallback,
  AvatarImage
} from "@/frontend/components/ui/avatar";
import { Button } from "@/frontend/components/ui/button";
import { Skeleton } from "@/frontend/components/ui/skeleton";
import { formatRelativeTime } from "@/frontend/lib/date";
import { mediaUrl } from "@/frontend/lib/media";
import { initials } from "@/frontend/lib/string";

import { CommentList } from "./components/CommentList";
import { MediaCarousel } from "./components/MediaCarousel";
import { PostDetailCaption } from "./components/PostDetailCaption";
import { PostedCommentsAck } from "./components/PostedCommentsAck";
import { usePostDetailActions } from "./hooks/usePostDetailActions";

export function PostDetailPage() {
  const navigate = useNavigate();
  const { postId = "" } = useParams();
  const { data: post, isPending, error, refetch } = usePostDetail(postId);
  const {
    replyTarget,
    onReply,
    clearReplyTarget,
    unacked,
    handlePosted,
    handleViewAck,
    setTopSentinel
  } = usePostDetailActions();
  const [expandedFor, setExpandedFor] = useState<string | null>(null);
  const { data: commentsData } = usePostComments(postId);

  const commentCount = commentsData?.pages[0]?.total;
  const commentsExpanded = expandedFor === postId && Boolean(commentCount);

  if (isPending) {
    return (
      <PageLayout
        header={<PageHeader title="Post" showBackButton />}
        className="max-w-5xl md:max-w-[calc(100svh+233px)]"
      >
        <PostDetailSkeleton />
      </PageLayout>
    );
  }

  if (error) {
    return (
      <PageLayout
        header={<PageHeader title="Post" showBackButton />}
        className="max-w-5xl md:max-w-[calc(100svh+233px)]"
      >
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
      <PageLayout
        header={<PageHeader title="Post" showBackButton />}
        className="max-w-5xl md:max-w-[calc(100svh+233px)]"
      >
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
    <PageLayout
      header={<PageHeader title="Post" showBackButton />}
      className="max-w-5xl md:max-w-[calc(100svh+233px)]"
    >
      <article className="grid grid-cols-1 w-full overflow-clip rounded-xl border bg-card md:h-[calc(100svh-201px)] md:grid-cols-[minmax(0,1fr)_400px] md:grid-rows-[minmax(0,1fr)] md:overflow-hidden">
        <MediaCarousel
          key={post.id}
          media={post.media}
          letterbox={post.letterboxStyle}
        />

        <div className="flex min-h-0 flex-col border-t md:border-t-0 md:border-l">
          <div
            className={cn(
              "grid grid-rows-[1fr] md:transition-[grid-template-rows] md:duration-300 md:ease-in-out md:motion-reduce:transition-none",
              commentsExpanded && "md:grid-rows-[0fr]"
            )}
          >
            <div
              className={cn(
                "min-h-0 overflow-hidden md:transition-opacity md:duration-200 md:motion-reduce:transition-none",
                commentsExpanded && "md:opacity-0"
              )}
            >
              <div className="flex items-center gap-3 px-4 py-3">
                <Avatar size="lg">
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
                <PostMenu
                  post={post}
                  onDeleted={() =>
                    executeBackNavigation({
                      navigate,
                      historyState: window.history.state,
                      backFallback: "/"
                    })
                  }
                />
              </div>

              {post.caption && <PostDetailCaption text={post.caption} />}

              <div className="px-4 py-2">
                <ReactionChips
                  targetType="post"
                  targetId={post.id}
                  reactions={post.reactions}
                  size="default"
                  showUsers
                />
              </div>
            </div>
          </div>

          <div className="hidden items-center justify-between px-4 py-1 md:flex">
            {commentCount !== undefined && (
              <p className="text-xs text-muted-foreground">
                {commentCount} {commentCount === 1 ? "comment" : "comments"}
              </p>
            )}
            {Boolean(commentCount) && (
              <Button
                variant="ghost"
                size="icon-xs"
                className="ml-auto"
                onClick={() =>
                  setExpandedFor(curr => (curr === postId ? null : postId))
                }
                aria-expanded={commentsExpanded}
                aria-label={
                  commentsExpanded ? "Show post details" : "Expand comments"
                }
              >
                <UnfoldVertical aria-hidden className="size-4" />
              </Button>
            )}
          </div>

          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-4 py-4 scrollbar-none [&::-webkit-scrollbar]:hidden">
            <div
              ref={setTopSentinel}
              aria-hidden="true"
              className="h-px scroll-mt-16 md:scroll-mt-0"
            />
            <CommentList postId={post.id} onReply={onReply} />
          </div>

          <div className="sticky bottom-0 z-10 bg-transparent px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-0 md:static md:py-3">
            <PostedCommentsAck comments={unacked} onView={handleViewAck} />
            <CommentComposer
              postId={post.id}
              replyTarget={replyTarget}
              onClearReply={clearReplyTarget}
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
    <div className="grid grid-cols-1 w-full overflow-hidden rounded-xl border bg-card md:h-[calc(100svh-201px)] md:grid-cols-[minmax(0,1fr)_400px] md:grid-rows-[minmax(0,1fr)]">
      <Skeleton className="aspect-square w-full md:aspect-auto md:h-full rounded-none" />
      <div className="flex flex-col border-t md:border-t-0 md:border-l">
        <div className="flex items-center gap-3 px-4 py-3">
          <Skeleton className="size-10 rounded-full" />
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
