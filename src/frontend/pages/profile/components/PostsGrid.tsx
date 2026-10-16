import { Camera } from "lucide-react";
import { Link } from "react-router";

import { useAuthorPosts } from "@/frontend/api/posts/query/useAuthorPosts";
import { PostCover } from "@/frontend/components/media/PostCover";
import { Button } from "@/frontend/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle
} from "@/frontend/components/ui/empty";
import { Skeleton } from "@/frontend/components/ui/skeleton";
import { useInfiniteScroll } from "@/frontend/hooks/useInfiniteScroll";

export function PostsGrid({
  username,
  own
}: {
  username: string;
  own: boolean;
}) {
  const posts = useAuthorPosts(username);
  const sentinelRef = useInfiniteScroll(posts);
  const tiles = posts.data?.pages.flatMap(page => page.items) ?? [];

  return (
    <div>
      {posts.isPending ? (
        <PostsGridSkeleton />
      ) : posts.isError ? (
        <div className="flex flex-col items-center gap-3 py-8 text-center">
          <p className="text-sm text-muted-foreground">
            Couldn&rsquo;t load posts
          </p>
          <Button variant="secondary" size="sm" onClick={() => posts.refetch()}>
            Try again
          </Button>
        </div>
      ) : tiles.length === 0 ? (
        <Empty className="flex-none gap-5 p-0 py-16">
          <EmptyHeader>
            <EmptyMedia variant="default">
              <div
                aria-hidden="true"
                className="group relative grid size-26 place-items-center"
              >
                <span className="absolute size-17.5 rounded-[18px] bg-muted shadow-xs -rotate-8 -translate-y-0.5 transition-transform duration-300 motion-reduce:transition-none group-hover:-rotate-15 group-hover:-translate-y-1" />
                <span className="relative grid size-19 place-items-center rounded-[18px] border border-border bg-card text-primary shadow-sm rotate-5 transition-transform duration-300 motion-reduce:transition-none group-hover:rotate-0 group-hover:scale-105">
                  <Camera className="size-7" />
                </span>
              </div>
            </EmptyMedia>
            <EmptyTitle className="text-[17px] font-semibold tracking-tight">
              No posts yet
            </EmptyTitle>
            <EmptyDescription className="max-w-[34ch] text-[13.5px]">
              {own
                ? "The moment you share a photo, it will appear here."
                : `@${username} hasn't shared any photos yet.`}
            </EmptyDescription>
          </EmptyHeader>
          {own && (
            <EmptyContent>
              <Button
                asChild
                variant="outline"
                className="h-8 rounded-full px-4 text-[13px] font-medium"
              >
                <Link to="/create">Share your first photo</Link>
              </Button>
            </EmptyContent>
          )}
        </Empty>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-1 sm:gap-2">
            {tiles.map(post => (
              <PostCover
                key={post.id}
                post={post}
                shape="square"
                variant="thumb"
              />
            ))}
          </div>
          <div ref={sentinelRef} aria-hidden="true" className="h-px" />
          {posts.isFetchingNextPage && (
            <p className="py-4 text-center text-xs text-muted-foreground">
              Loading more…
            </p>
          )}
        </>
      )}
    </div>
  );
}

export function PostsGridSkeleton() {
  return (
    <div className="grid grid-cols-3 gap-1 sm:gap-2">
      {Array.from({ length: 9 }, (_, index) => (
        <Skeleton key={index} className="aspect-square rounded-lg" />
      ))}
    </div>
  );
}
