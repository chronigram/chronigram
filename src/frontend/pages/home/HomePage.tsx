import { ImageOff } from "lucide-react";
import { Link } from "react-router";

import { useTimeline } from "@/frontend/api/posts/query/useTimeline";
import { PageHeader } from "@/frontend/components/layout/PageHeader";
import { PageLayout } from "@/frontend/components/layout/PageLayout";
import { TIMELINE_COLUMN_PX } from "@/frontend/components/media/constants";
import {
  naturalCoverHeightPx,
  timelineItemChromePx
} from "@/frontend/components/media/dimensions";
import { Button } from "@/frontend/components/ui/button";
import { Skeleton } from "@/frontend/components/ui/skeleton";
import { useElementWidth } from "@/frontend/hooks/useElementWidth";
import { useInfiniteScroll } from "@/frontend/hooks/useInfiniteScroll";
import { useViewportHeight } from "@/frontend/hooks/useViewportHeight";
import { formatTimelineDate, timelineDayKey } from "@/frontend/lib/date";

import { TimelineCard } from "./components/TimelineCard";

export function HomePage() {
  const timeline = useTimeline();
  const sentinelRef = useInfiniteScroll(timeline);
  const items = timeline.data?.pages.flatMap(page => page.items) ?? [];
  const [feedRef, columnWidth] =
    useElementWidth<HTMLDivElement>(TIMELINE_COLUMN_PX);
  const viewportHeight = useViewportHeight();

  return (
    <PageLayout header={<PageHeader title="Chronigram" />} className="max-w-lg">
      {timeline.isPending ? (
        <TimelineSkeleton />
      ) : timeline.isError ? (
        <div className="flex flex-col items-center gap-3 py-16 text-center">
          <p className="text-sm text-muted-foreground">
            Couldn&rsquo;t load the timeline
          </p>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => timeline.refetch()}
          >
            Try again
          </Button>
        </div>
      ) : items.length === 0 ? (
        <div className="flex flex-col items-center gap-3 py-16 text-center text-muted-foreground">
          <ImageOff className="size-10" />
          <p className="text-sm">No posts yet</p>
          <Button asChild variant="link" className="p-0">
            <Link to="/create">Share the first photo</Link>
          </Button>
        </div>
      ) : (
        <div ref={feedRef} className="flex flex-col gap-8">
          {items.map((item, index) => {
            const hasDivider =
              index === 0 ||
              timelineDayKey(item.createdAt) !==
                timelineDayKey(items[index - 1]!.createdAt);
            return (
              <div
                key={item.id}
                className="flex flex-col gap-6"
                style={{
                  contentVisibility: "auto",
                  containIntrinsicSize: `auto ${Math.ceil(
                    naturalCoverHeightPx(
                      item.cover,
                      columnWidth,
                      viewportHeight
                    ) + timelineItemChromePx(item, hasDivider, columnWidth)
                  )}px`
                }}
              >
                {hasDivider && (
                  <h2 className="flex items-center gap-2.5 text-sm font-medium text-muted-foreground">
                    <span
                      aria-hidden="true"
                      className="size-1.5 rounded-full bg-muted-foreground/60"
                    />
                    {formatTimelineDate(item.createdAt)}
                  </h2>
                )}
                <TimelineCard item={item} />
              </div>
            );
          })}
          <div ref={sentinelRef} aria-hidden="true" className="h-px" />
          {timeline.isFetchingNextPage && (
            <p className="py-4 text-center text-xs text-muted-foreground">
              Loading more…
            </p>
          )}
        </div>
      )}
    </PageLayout>
  );
}

function TimelineSkeleton() {
  return (
    <div className="flex flex-col gap-8" aria-hidden="true">
      {Array.from({ length: 3 }, (_, index) => (
        <div key={index} className="flex flex-col gap-3">
          <div className="flex items-center gap-2.5">
            <Skeleton className="size-6 rounded-full" />
            <div className="flex flex-col gap-1.5">
              <Skeleton className="h-3.5 w-24" />
              <Skeleton className="h-3 w-16" />
            </div>
          </div>
          <Skeleton className="aspect-4/5 w-full rounded-xl" />
        </div>
      ))}
    </div>
  );
}
