import { useCallback, useEffect, useState } from "react";

import { useDebounce } from "@uidotdev/usehooks";
import { cn } from "cn";
import { Loader2, Search, X } from "lucide-react";

import type { GifPickerItem } from "@/backend/modules/gifs/model";
import { useGifFeed } from "@/frontend/api/gifs/query/useGifFeed";
import { Button } from "@/frontend/components/ui/button";
import { Input } from "@/frontend/components/ui/input";
import { Skeleton } from "@/frontend/components/ui/skeleton";
import { useElementWidth } from "@/frontend/hooks/useElementWidth";
import { useInfiniteScroll } from "@/frontend/hooks/useInfiniteScroll";
import { apiErrorMessage } from "@/frontend/lib/api-error";
import {
  GIF_SEARCH_PLACEHOLDERS,
  MAX_GIF_SEARCH_QUERY_LENGTH,
  type GifSearchProvider
} from "@/shared/gifs";

import { distributeMasonryColumns } from "./masonry";

const SEARCH_DEBOUNCE_MS = 300;
const FALLBACK_WIDTH_PX = 356;
const THREE_COLUMN_MIN_WIDTH_PX = 460;
const SCROLL_ROOT_MARGIN = "200px";

export function GifPickerContent({
  provider,
  open,
  onSelect,
  autoFocus = false,
  className
}: {
  provider: GifSearchProvider;
  open: boolean;
  onSelect: (item: GifPickerItem) => void;
  autoFocus?: boolean;
  className?: string;
}) {
  const [query, setQuery] = useState("");
  const debouncedQuery = useDebounce(query, SEARCH_DEBOUNCE_MS);
  const feed = useGifFeed(debouncedQuery, open);
  const [scrollRoot, setScrollRoot] = useState<HTMLDivElement | null>(null);
  const [setWidthRef, width] =
    useElementWidth<HTMLDivElement>(FALLBACK_WIDTH_PX);
  const sentinelRef = useInfiniteScroll(
    {
      hasNextPage: feed.hasNextPage && !feed.isFetchNextPageError,
      isFetchingNextPage: feed.isFetchingNextPage,
      fetchNextPage: feed.fetchNextPage
    },
    {
      root: scrollRoot,
      rootMargin: SCROLL_ROOT_MARGIN
    }
  );

  useEffect(() => {
    if (scrollRoot) scrollRoot.scrollTop = 0;
  }, [debouncedQuery, scrollRoot]);

  const attachScrollRef = useCallback(
    (node: HTMLDivElement | null) => {
      setWidthRef(node);
      setScrollRoot(node);
    },
    [setWidthRef]
  );

  const items = feed.data?.pages.flatMap(page => page.items) ?? [];
  const columnCount = width >= THREE_COLUMN_MIN_WIDTH_PX ? 3 : 2;
  const columns = distributeMasonryColumns(items, columnCount);

  return (
    <div className={cn("flex flex-col overflow-hidden", className)}>
      <div
        ref={attachScrollRef}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
      >
        <div className="sticky top-0 z-10 border-b bg-popover/95 p-2 backdrop-blur-sm">
          <div className="relative">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 left-3 my-auto size-4 text-muted-foreground"
            />
            <Input
              type="text"
              value={query}
              onChange={event => setQuery(event.target.value)}
              placeholder={GIF_SEARCH_PLACEHOLDERS[provider]}
              aria-label="Search GIFs"
              enterKeyHint="search"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              maxLength={MAX_GIF_SEARCH_QUERY_LENGTH}
              autoFocus={autoFocus}
              className="pl-9 pr-9"
            />
            {query.length > 0 && (
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="absolute inset-y-0 right-1 my-auto text-muted-foreground hover:bg-transparent dark:hover:bg-transparent"
                onClick={() => setQuery("")}
                aria-label="Clear search"
              >
                <X className="size-4" />
              </Button>
            )}
          </div>
        </div>

        <div className="p-2">
          {feed.isPending ? (
            <GifPickerSkeleton columnCount={columnCount} />
          ) : feed.isError && !feed.data ? (
            <div className="flex flex-col items-center gap-3 px-4 py-10 text-center">
              <p className="text-sm text-muted-foreground">
                {apiErrorMessage(feed.error, "Couldn't load GIFs.")}
              </p>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => void feed.refetch()}
              >
                Retry
              </Button>
            </div>
          ) : items.length === 0 ? (
            <p className="px-4 py-10 text-center text-sm text-muted-foreground">
              No GIFs found
            </p>
          ) : (
            <>
              <div className="flex items-start gap-1.5">
                {columns.map((column, columnIndex) => (
                  <div
                    key={`column-${columnIndex}`}
                    className="flex min-w-0 flex-1 flex-col gap-1.5"
                  >
                    {column.map(item => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => onSelect(item)}
                        className="relative w-full cursor-pointer overflow-hidden rounded-md bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none"
                        style={{
                          aspectRatio: `${item.preview.width} / ${item.preview.height}`
                        }}
                      >
                        <img
                          src={item.preview.url}
                          alt={item.title || "GIF"}
                          loading="lazy"
                          decoding="async"
                          className="size-full object-cover"
                        />
                      </button>
                    ))}
                  </div>
                ))}
              </div>

              <div
                ref={sentinelRef}
                className="flex h-8 items-center justify-center"
              >
                {feed.isFetchingNextPage && (
                  <>
                    <Loader2
                      aria-hidden="true"
                      className="size-4 animate-spin text-muted-foreground"
                    />
                    <span className="sr-only">Loading more GIFs</span>
                  </>
                )}
              </div>

              {feed.isFetchNextPageError && (
                <div className="flex items-center justify-center gap-2 pb-2 text-xs text-muted-foreground">
                  <span>
                    {apiErrorMessage(feed.error, "Couldn't load more GIFs.")}
                  </span>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => void feed.fetchNextPage()}
                  >
                    Retry
                  </Button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function GifPickerSkeleton({ columnCount }: { columnCount: number }) {
  return (
    <div aria-hidden="true" className="flex items-start gap-1.5">
      {Array.from({ length: columnCount }, (_, columnIndex) => (
        <div
          key={`column-${columnIndex}`}
          className="flex min-w-0 flex-1 flex-col gap-1.5"
        >
          {[92, 128, 108].map((height, index) => (
            <Skeleton
              key={index}
              className="w-full rounded-md"
              style={{ height: height + columnIndex * 12 }}
            />
          ))}
        </div>
      ))}
    </div>
  );
}
