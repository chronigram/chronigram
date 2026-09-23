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

export function prependReply(
  data: InfiniteData<Paginated<CommentView>>,
  reply: CommentView
): { data: InfiniteData<Paginated<CommentView>>; found: boolean } {
  let found = false;
  const pages = data.pages.map(page => ({
    ...page,
    items: page.items.map(root => {
      if (root.id === reply.parentId) {
        found = true;
        return {
          ...root,
          replyCount: root.replyCount + 1,
          replies: [reply, ...root.replies]
        };
      }
      return root;
    })
  }));
  return { data: { ...data, pages }, found };
}

export function applyCreatedComment(
  qc: QueryClient,
  queryKey: readonly ["comments", "post", string],
  comment: CommentView
): void {
  const existing =
    qc.getQueryData<InfiniteData<Paginated<CommentView>>>(queryKey);
  if (!existing) {
    qc.invalidateQueries({ queryKey });
    return;
  }

  if (comment.parentId === null) {
    qc.setQueryData(queryKey, prependComment(existing, comment));
  } else {
    const { data, found } = prependReply(existing, comment);
    if (found) {
      qc.setQueryData(queryKey, data);
    } else {
      qc.invalidateQueries({ queryKey });
    }
  }
}
