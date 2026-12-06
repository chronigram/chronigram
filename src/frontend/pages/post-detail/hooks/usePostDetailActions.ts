import { useCallback, useEffect, useRef, useState } from "react";

import { useQueryClient, type InfiniteData } from "@tanstack/react-query";

import type { Paginated } from "@/backend/lib/responses";
import type { CommentView, ReplyView } from "@/backend/modules/comments/model";
import {
  fetchRepliesPage,
  repliesKey
} from "@/frontend/api/comments/query/useThreadReplies";
import type { ReplyTarget } from "@/frontend/components/comment-composer/CommentComposer";
import { useInView } from "@/frontend/hooks/useInView";

export function usePostDetailActions() {
  const qc = useQueryClient();

  const [replyTarget, setReplyTarget] = useState<ReplyTarget | null>(null);
  const [scrollToReplyId, setScrollToReplyId] = useState<string | null>(null);
  const [unacked, setUnacked] = useState<CommentView[]>([]);
  const [topSentinelRef, topInView] = useInView<HTMLDivElement>();
  const topEl = useRef<HTMLDivElement | null>(null);

  const setTopSentinel = useCallback(
    (node: HTMLDivElement | null) => {
      topEl.current = node;
      topSentinelRef(node);
    },
    [topSentinelRef]
  );

  function handlePosted(comment: CommentView) {
    if (comment.parentId) {
      const threadData = qc.getQueryData<InfiniteData<Paginated<ReplyView>>>(
        repliesKey(comment.parentId)
      );
      const isFullyLoaded =
        threadData !== undefined &&
        threadData.pages.length > 0 &&
        threadData.pages[threadData.pages.length - 1]?.nextCursor === undefined;

      if (isFullyLoaded) {
        setScrollToReplyId(comment.id);
      } else {
        setUnacked(prev => [...prev, comment]);
      }
      return;
    }

    if (topInView) return;
    setUnacked(prev => [...prev, comment]);
  }

  async function viewReply(reply: CommentView) {
    if (!reply.parentId) return;
    const rootId = reply.parentId;

    try {
      let data: InfiniteData<Paginated<ReplyView>> | undefined =
        qc.getQueryData<InfiniteData<Paginated<ReplyView>>>(repliesKey(rootId));
      if (!data) {
        const firstPage = await fetchRepliesPage(rootId, undefined, 50);
        data = {
          pageParams: [undefined],
          pages: [firstPage]
        };
        qc.setQueryData(repliesKey(rootId), data);
      }

      while (data && data.pages.length > 0) {
        const lastPage: Paginated<ReplyView> | undefined =
          data.pages[data.pages.length - 1];
        const nextCursor: string | undefined = lastPage?.nextCursor;
        if (!nextCursor) break;
        const nextPage = await fetchRepliesPage(rootId, nextCursor, 50);
        data = {
          pageParams: [...data.pageParams, nextCursor],
          pages: [...data.pages, nextPage]
        };
        qc.setQueryData(repliesKey(rootId), data);
      }

      setUnacked(prev => prev.filter(c => c.id !== reply.id));
      setScrollToReplyId(reply.id);
    } catch {
      // Keep unacked on error so user can retry
    }
  }

  function handleViewAck() {
    const latest = unacked[unacked.length - 1];
    if (!latest) return;
    if (latest.parentId) {
      void viewReply(latest);
    } else {
      viewAtTop();
    }
  }

  useEffect(() => {
    if (!scrollToReplyId) return;
    const el = document.querySelector(`[data-comment-id="${scrollToReplyId}"]`);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "nearest" });
      setScrollToReplyId(null);
    } else {
      const raf = requestAnimationFrame(() => {
        const retryEl = document.querySelector(
          `[data-comment-id="${scrollToReplyId}"]`
        );
        if (retryEl) {
          retryEl.scrollIntoView({ behavior: "smooth", block: "nearest" });
          setScrollToReplyId(null);
        }
      });
      return () => cancelAnimationFrame(raf);
    }
  }, [scrollToReplyId]);

  useEffect(() => {
    if (topInView) {
      setUnacked(prev => prev.filter(c => c.parentId !== null));
    }
  }, [topInView]);

  function viewAtTop() {
    setUnacked(prev => prev.filter(c => c.parentId !== null));
    topEl.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  return {
    replyTarget,
    onReply: setReplyTarget,
    clearReplyTarget: () => setReplyTarget(null),
    unacked,
    handlePosted,
    handleViewAck,
    setTopSentinel
  };
}
