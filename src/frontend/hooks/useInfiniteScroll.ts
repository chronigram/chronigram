import { useEffect } from "react";

import { type InViewOptions, useInView } from "./useInView";

export type InfiniteQueryControls = {
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  fetchNextPage: () => unknown;
};

export type ViewportBounds = {
  top: number;
  bottom: number;
};

export type NextPageTrigger = {
  inView: boolean;
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  sentinel: { top: number; bottom: number } | null;
  viewport: ViewportBounds;
};

const ROOT_MARGIN_PX = /^(-?\d+(?:\.\d+)?)px$/;

function marginPx(token: string | undefined): number {
  if (!token) return 0;
  const match = ROOT_MARGIN_PX.exec(token);
  return match ? Number(match[1]) : 0;
}

function verticalRootMargin(rootMargin: string | undefined): {
  top: number;
  bottom: number;
} {
  const tokens = rootMargin?.trim().split(/\s+/).filter(Boolean) ?? [];
  const top = tokens[0];
  const bottom = tokens[2] ?? top;
  return { top: marginPx(top), bottom: marginPx(bottom) };
}

export function scrollViewportBounds(
  root: Element | null,
  rootMargin: string | undefined,
  viewportHeight: number
): ViewportBounds {
  const margin = verticalRootMargin(rootMargin);
  if (!root) {
    return { top: 0 - margin.top, bottom: viewportHeight + margin.bottom };
  }
  const rect = root.getBoundingClientRect();
  return {
    top: rect.top - margin.top,
    bottom: rect.bottom + margin.bottom
  };
}

export function shouldFetchNextPage(trigger: NextPageTrigger): boolean {
  if (!trigger.inView || !trigger.hasNextPage || trigger.isFetchingNextPage) {
    return false;
  }
  if (!trigger.sentinel) return true;
  return (
    trigger.sentinel.bottom > trigger.viewport.top &&
    trigger.sentinel.top < trigger.viewport.bottom
  );
}

export function useInfiniteScroll(
  query: InfiniteQueryControls,
  options?: InViewOptions
) {
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = query;
  const root = options?.root ?? null;
  const rootMargin = options?.rootMargin;
  const [sentinelRef, sentinelInView, getSentinel] = useInView<HTMLDivElement>({
    root,
    rootMargin
  });

  useEffect(() => {
    const node = getSentinel();
    const rect = node?.getBoundingClientRect();
    if (
      shouldFetchNextPage({
        inView: sentinelInView,
        hasNextPage,
        isFetchingNextPage,
        sentinel: rect ? { top: rect.top, bottom: rect.bottom } : null,
        viewport: scrollViewportBounds(root, rootMargin, window.innerHeight)
      })
    ) {
      fetchNextPage();
    }
  }, [
    root,
    rootMargin,
    sentinelInView,
    hasNextPage,
    isFetchingNextPage,
    fetchNextPage,
    getSentinel
  ]);

  return sentinelRef;
}
