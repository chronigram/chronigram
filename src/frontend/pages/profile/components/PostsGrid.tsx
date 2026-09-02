import { useEffect } from "react";

import { ImageOff } from "lucide-react";
import { Link } from "react-router";

import { useAuthorPosts } from "@/frontend/api/posts/query/useAuthorPosts";
import { Button } from "@/frontend/components/ui/button";
import { Skeleton } from "@/frontend/components/ui/skeleton";

import { GridImage } from "./GridImage";
import { useInView } from "../hooks/useInView";

export function PostsGrid({
  username,
  own
}: {
  username: string;
  own: boolean;
}) {
  const posts = useAuthorPosts(username);
  const [sentinelRef, sentinelInView] = useInView<HTMLDivElement>();
  const tiles = posts.data?.pages.flatMap(page => page.items) ?? [];
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = posts;

  useEffect(() => {
    if (sentinelInView && hasNextPage && !isFetchingNextPage) {
      void fetchNextPage();
    }
  }, [sentinelInView, hasNextPage, isFetchingNextPage, fetchNextPage]);

  return (
    <div className="border-t pt-6">
      {posts.isPending ? (
        <PostsGridSkeleton />
      ) : posts.isError ? (
        <div className="flex flex-col items-center gap-3 py-8 text-center">
          <p className="text-sm text-muted-foreground">
            Couldn&rsquo;t load posts
          </p>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void posts.refetch()}
          >
            Try again
          </Button>
        </div>
      ) : tiles.length === 0 ? (
        <div className="flex flex-col items-center gap-3 py-8 text-center text-muted-foreground">
          <ImageOff className="size-10" />
          <p className="text-sm">No posts yet</p>
          {own && (
            <Button asChild variant="link" className="p-0">
              <Link to="/create">Share your first photo</Link>
            </Button>
          )}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-1 sm:gap-2">
            {tiles.map(post => (
              <GridImage key={post.id} post={post} />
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
