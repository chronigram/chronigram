import { useEffect } from "react";

import { useInView } from "./useInView";

export type InfiniteQueryControls = {
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  fetchNextPage: () => unknown;
};

export type NextPageTrigger = {
  inView: boolean;
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  sentinel: { top: number; bottom: number } | null;
  viewportHeight: number;
};

export function shouldFetchNextPage(trigger: NextPageTrigger): boolean {
  if (!trigger.inView || !trigger.hasNextPage || trigger.isFetchingNextPage) {
    return false;
  }
  if (!trigger.sentinel) return true;
  return (
    trigger.sentinel.bottom > 0 && trigger.sentinel.top < trigger.viewportHeight
  );
}

export function useInfiniteScroll(query: InfiniteQueryControls) {
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = query;
  const [sentinelRef, sentinelInView, getSentinel] =
    useInView<HTMLDivElement>();

  useEffect(() => {
    const node = getSentinel();
    const rect = node?.getBoundingClientRect();
    if (
      shouldFetchNextPage({
        inView: sentinelInView,
        hasNextPage,
        isFetchingNextPage,
        sentinel: rect ? { top: rect.top, bottom: rect.bottom } : null,
        viewportHeight: window.innerHeight
      })
    ) {
      fetchNextPage();
    }
  }, [
    sentinelInView,
    hasNextPage,
    isFetchingNextPage,
    fetchNextPage,
    getSentinel
  ]);

  return sentinelRef;
}
