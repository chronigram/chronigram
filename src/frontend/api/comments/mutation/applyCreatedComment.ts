import type { InfiniteData, QueryClient } from "@tanstack/react-query";

import type { Paginated } from "@/backend/lib/responses";
import type { CommentView, ReplyView } from "@/backend/modules/comments/model";
import { repliesKey } from "@/frontend/api/comments/query/useThreadReplies";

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

export function bumpReplyCount(
  data: InfiniteData<Paginated<CommentView>>,
  reply: ReplyView
): { data: InfiniteData<Paginated<CommentView>>; found: boolean } {
  let found = false;
  const pages = data.pages.map(page => ({
    ...page,
    items: page.items.map(root => {
      if (root.id === reply.parentId) {
        found = true;
        return {
          ...root,
          replyCount: root.replyCount + 1
        };
      }
      return root;
    })
  }));
  return { data: { ...data, pages }, found };
}

export function appendThreadReply(
  data: InfiniteData<Paginated<ReplyView>>,
  reply: ReplyView,
  complete: boolean
): InfiniteData<Paginated<ReplyView>> {
  const lastPageIndex = data.pages.length - 1;
  return {
    ...data,
    pages: data.pages.map((page, index) => ({
      ...page,
      total: page.total + 1,
      items:
        complete && index === lastPageIndex
          ? [...page.items, reply]
          : page.items
    }))
  };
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
  } else if (comment.parentId === null) {
    qc.setQueryData(queryKey, prependComment(existing, comment));
  } else {
    const { data, found } = bumpReplyCount(existing, comment);
    if (found) {
      qc.setQueryData(queryKey, data);
    } else {
      qc.invalidateQueries({ queryKey });
    }
  }

  if (comment.parentId !== null) {
    const threadKey = repliesKey(comment.parentId);
    const threadData =
      qc.getQueryData<InfiniteData<Paginated<ReplyView>>>(threadKey);
    if (threadData && threadData.pages.length > 0) {
      const lastPage = threadData.pages[threadData.pages.length - 1];
      const complete =
        lastPage !== undefined && lastPage.nextCursor === undefined;
      qc.setQueryData(
        threadKey,
        appendThreadReply(threadData, comment, complete)
      );
    }
  }
}
