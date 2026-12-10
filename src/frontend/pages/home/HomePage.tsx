import { Camera, Presentation } from "lucide-react";
import { Link } from "react-router";

import { useTimeline } from "@/frontend/api/posts/query/useTimeline";
import { ChronigramLogotype } from "@/frontend/components/brand/ChronigramLogotype";
import { PageHeader } from "@/frontend/components/layout/PageHeader";
import { PageLayout } from "@/frontend/components/layout/PageLayout";
import { TIMELINE_COLUMN_PX } from "@/frontend/components/media/constants";
import {
  naturalCoverHeightPx,
  timelineItemChromePx
} from "@/frontend/components/media/dimensions";
import { Badge } from "@/frontend/components/ui/badge";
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
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger
} from "@/frontend/components/ui/tooltip";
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
    <PageLayout
      header={
        <PageHeader
          title={
            <>
              <span className="sr-only">Chronigram</span>
              <ChronigramLogotype
                aria-hidden="true"
                className="block h-8 w-auto"
              />
            </>
          }
          trailing={
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  asChild
                  variant="ghost"
                  size="icon"
                  aria-label="Immersive Mode"
                >
                  <Link to="/immersive?feed=timeline">
                    <Presentation aria-hidden="true" />
                  </Link>
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom" align="end" sideOffset={6}>
                Immersive Mode
              </TooltipContent>
            </Tooltip>
          }
        />
      }
    >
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
              Your timeline is ready
            </EmptyTitle>
            <EmptyDescription className="max-w-[34ch] text-[13.5px]">
              The moment anyone shares a photo, it will appear here in order.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button
              asChild
              variant="outline"
              className="h-8 rounded-full px-4 text-[13px] font-medium"
            >
              <Link to="/create">Share the first photo</Link>
            </Button>
          </EmptyContent>
        </Empty>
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
                  <h2 className="flex justify-center">
                    <Badge
                      variant="secondary"
                      className="h-7 rounded-full px-3.5 tracking-normal shadow-xs"
                    >
                      {formatTimelineDate(item.createdAt)}
                    </Badge>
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
          {!timeline.hasNextPage && !timeline.isFetchingNextPage && (
            <Empty className="flex-none gap-3 p-0 py-1">
              <EmptyHeader>
                <EmptyMedia variant="default">
                  <span aria-hidden="true" className="text-2xl leading-none">
                    ❤️
                  </span>
                </EmptyMedia>
                <EmptyTitle className="text-[15px] font-semibold tracking-tight">
                  You're all caught up
                </EmptyTitle>
                <EmptyDescription className="max-w-[36ch] text-[13px]">
                  That's every post shared so far. New photos will appear here
                  as they're posted.
                </EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                <Button
                  asChild
                  variant="outline"
                  className="h-8 rounded-full px-4 text-[13px] font-medium"
                >
                  <Link to="/create">Share a photo</Link>
                </Button>
              </EmptyContent>
            </Empty>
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
            <Skeleton className="size-10 rounded-full" />
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
              <Skeleton className="h-3.5 w-32" />
              <Skeleton className="h-2.5 w-14" />
            </div>
            <Skeleton className="size-5 rounded-full" />
          </div>
          <Skeleton className="aspect-4/5 w-full rounded-xl" />
          <div className="flex flex-col gap-1.5">
            <Skeleton className="h-3.5 w-full" />
            <Skeleton className="h-3.5 w-3/5" />
          </div>
        </div>
      ))}
    </div>
  );
}
