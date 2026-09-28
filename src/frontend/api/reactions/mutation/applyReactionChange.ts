import type { InfiniteData, QueryClient } from "@tanstack/react-query";

import type { Paginated } from "@/backend/lib/responses";
import type { CommentView, ReplyView } from "@/backend/modules/comments/model";
import type {
  PostDetailView,
  PostView,
  TimelineItemView
} from "@/backend/modules/posts/model";
import type {
  ReactionMutationResult,
  ReactionSummary
} from "@/backend/modules/reactions/model";
import { reactionGroupsKey } from "@/frontend/api/reactions/query/useReactionGroups";

function isPaginatedData<
  T extends { id: string; reactions: ReactionSummary[] }
>(data: unknown): data is InfiniteData<Paginated<T>> {
  return (
    typeof data === "object" &&
    data !== null &&
    "pages" in data &&
    Array.isArray((data as { pages: unknown }).pages)
  );
}

function isDetailItem<T extends { id: string; reactions: ReactionSummary[] }>(
  data: unknown
): data is T {
  return (
    typeof data === "object" &&
    data !== null &&
    !("pages" in data) &&
    "id" in data &&
    typeof (data as { id: unknown }).id === "string"
  );
}

function patchPaginatedPages<
  T extends { id: string; reactions: ReactionSummary[] }
>(
  data: InfiniteData<Paginated<T>>,
  targetId: string,
  reactions: ReactionSummary[]
): { data: InfiniteData<Paginated<T>>; matched: boolean } {
  let matched = false;
  const pages = data.pages.map(page => {
    let pageMatched = false;
    const items = page.items.map(item => {
      if (item.id === targetId) {
        matched = true;
        pageMatched = true;
        return { ...item, reactions };
      }
      return item;
    });
    return pageMatched ? { ...page, items } : page;
  });
  return {
    data: matched ? { ...data, pages } : data,
    matched
  };
}

export function patchPostsData(
  oldData: unknown,
  targetId: string,
  reactions: ReactionSummary[]
): { data: unknown; matched: boolean } {
  if (isPaginatedData<PostView | TimelineItemView>(oldData)) {
    return patchPaginatedPages(oldData, targetId, reactions);
  }

  if (isDetailItem<PostDetailView>(oldData) && oldData.id === targetId) {
    return {
      data: { ...oldData, reactions },
      matched: true
    };
  }

  return { data: oldData, matched: false };
}

export function patchCommentsData(
  oldData: unknown,
  targetId: string,
  reactions: ReactionSummary[]
): { data: unknown; matched: boolean } {
  if (isPaginatedData<CommentView | ReplyView>(oldData)) {
    return patchPaginatedPages(oldData, targetId, reactions);
  }

  return { data: oldData, matched: false };
}

export function applyReactionChange(
  qc: QueryClient,
  change: ReactionMutationResult
): void {
  const { targetType, targetId, reactions } = change;
  let anyMatched = false;

  if (targetType === "post") {
    qc.setQueriesData({ queryKey: ["posts"] }, oldData => {
      const result = patchPostsData(oldData, targetId, reactions);
      if (result.matched) anyMatched = true;
      return result.data;
    });
    if (!anyMatched) {
      qc.invalidateQueries({ queryKey: ["posts"] });
    }
  } else {
    qc.setQueriesData({ queryKey: ["comments"] }, oldData => {
      const result = patchCommentsData(oldData, targetId, reactions);
      if (result.matched) anyMatched = true;
      return result.data;
    });
    if (!anyMatched) {
      qc.invalidateQueries({ queryKey: ["comments"] });
    }
  }

  qc.invalidateQueries({
    queryKey: reactionGroupsKey(targetType, targetId)
  });
}
