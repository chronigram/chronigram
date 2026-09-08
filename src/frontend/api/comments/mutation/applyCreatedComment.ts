import type { InfiniteData, QueryClient } from "@tanstack/react-query";

import type { Paginated } from "@/backend/lib/responses";
import type { CommentView } from "@/backend/modules/comments/model";

export function prependComment(
  data: InfiniteData<Paginated<CommentView>>,
  comment: CommentView
): InfiniteData<Paginated<CommentView>> {
  return {
    ...data,
    pages: data.pages.map((page, index) =>
      index === 0
        ? { ...page, items: [comment, ...page.items], total: page.total + 1 }
        : page
    )
  };
}

export function applyCreatedComment(
  qc: QueryClient,
  queryKey: readonly ["comments", "post", string],
  comment: CommentView
): void {
  const existing =
    qc.getQueryData<InfiniteData<Paginated<CommentView>>>(queryKey);
  if (existing) {
    qc.setQueryData(queryKey, prependComment(existing, comment));
  } else {
    qc.invalidateQueries({ queryKey });
  }
}
