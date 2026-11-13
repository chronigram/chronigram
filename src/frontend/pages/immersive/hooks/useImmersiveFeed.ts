import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  useInfiniteQuery,
  useQuery,
  useQueryClient
} from "@tanstack/react-query";
import { useSearchParams } from "react-router";

import type { PostDetailView } from "@/backend/modules/posts/model";
import { postCommentsOptions } from "@/frontend/api/comments/query/usePostComments";
import { authorPostsOptions } from "@/frontend/api/posts/query/useAuthorPosts";
import { postDetailOptions } from "@/frontend/api/posts/query/usePostDetail";
import { timelineOptions } from "@/frontend/api/posts/query/useTimeline";
import { userProfileOptions } from "@/frontend/api/users/query/useUserProfile";
import { mediaUrl } from "@/frontend/lib/media";

import type { StreamComment } from "./useDriftStream";
import {
  calculateIsAtEnd,
  determineTransitionKind,
  flattenSlides,
  type ImmersiveSlideRef,
  parseImmersiveParams,
  resolveSlideIndex,
  type SlidePosition
} from "../helpers";

export function useImmersiveFeed() {
  const [searchParams] = useSearchParams();
  const feedMode = useMemo(
    () => parseImmersiveParams(searchParams),
    [searchParams]
  );

  const queryClient = useQueryClient();

  const isUserMode = feedMode.type === "user";
  const isTimeline = feedMode.type === "timeline";
  const username = isUserMode ? feedMode.username : "";

  const timelineQuery = useInfiniteQuery({
    ...timelineOptions(),
    enabled: isTimeline
  });
  const authorQuery = useInfiniteQuery({
    ...authorPostsOptions(username),
    enabled: isUserMode
  });
  const userProfileQuery = useQuery({
    ...userProfileOptions(username),
    enabled: isUserMode
  });

  const isUnknownUser =
    isUserMode &&
    ((authorQuery.error as { status?: number } | null)?.status === 404 ||
      (userProfileQuery.error as { status?: number } | null)?.status === 404);
  const missingUsername = isUnknownUser ? username : null;

  const activeFeedQuery = isTimeline ? timelineQuery : authorQuery;

  const posts = useMemo(() => {
    return activeFeedQuery.data?.pages.flatMap(p => p.items) ?? [];
  }, [activeFeedQuery.data?.pages]);

  const [detailMap, setDetailMap] = useState<
    Map<string, PostDetailView | null>
  >(() => new Map());

  // Flattened slide sequence
  const fallbackAuthor = useMemo(() => {
    if (isTimeline || !userProfileQuery.data) return undefined;
    const profile = userProfileQuery.data;
    return {
      id: profile.id,
      name: profile.name,
      username: profile.username,
      avatar: profile.avatar
    };
  }, [isTimeline, userProfileQuery.data]);

  const slides = useMemo(() => {
    return flattenSlides(posts, detailMap, fallbackAuthor);
  }, [posts, detailMap, fallbackAuthor]);

  const [position, setPosition] = useState<SlidePosition>(null);
  const lastIndexRef = useRef(0);

  useEffect(() => {
    if (position === null && slides.length > 0) {
      const first = slides[0];
      if (first) {
        setPosition({ postId: first.postId, mediaIndex: first.mediaIndex });
      }
    }
  }, [position, slides]);

  const currentSlideIndex = useMemo(() => {
    const idx = resolveSlideIndex(position, slides, lastIndexRef.current);
    lastIndexRef.current = idx;
    return idx;
  }, [position, slides]);

  // Transition request callback to trigger WAAPI in the stage
  const [transitionRequest, setTransitionRequest] = useState<{
    dir: 1 | -1;
    kind: "within" | "cross" | "none";
    timestamp: number;
  }>({
    dir: 1,
    kind: "none",
    timestamp: Date.now()
  });

  const [bounceRequest, setBounceRequest] = useState<{
    dir: 1 | -1;
    timestamp: number;
  } | null>(null);

  const currentSlide: ImmersiveSlideRef | null =
    slides[currentSlideIndex] ?? null;
  const currentPostId = currentSlide?.postId ?? null;

  const commentsQuery = useInfiniteQuery({
    ...postCommentsOptions(currentPostId ?? "", "asc"),
    enabled: Boolean(currentPostId)
  });
  const commentsQueue = useMemo<StreamComment[]>(() => {
    if (!currentPostId || !commentsQuery.data) return [];
    const allComments = commentsQuery.data.pages.flatMap(p => p.items);

    return allComments
      .filter(
        c =>
          c.deletedAt === null && (Boolean(c.body?.trim()) || Boolean(c.media))
      )
      .map(c => {
        const isAnimated = c.media?.animated ?? false;
        const mediaThumb = c.media
          ? {
              src: mediaUrl(
                isAnimated
                  ? c.media.path
                  : (c.media.variants?.thumb ?? c.media.path)
              ),
              w: c.media.width ?? 300,
              h: c.media.height ?? 300
            }
          : null;
        return {
          id: c.id,
          author: c.author,
          body: c.body,
          media: mediaThumb
        };
      });
  }, [commentsQuery.data, currentPostId]);

  const handleNeedMoreComments = useCallback(() => {
    if (commentsQuery.hasNextPage && !commentsQuery.isFetchingNextPage) {
      void commentsQuery.fetchNextPage();
    }
  }, [commentsQuery]);

  const activePostIndex = posts.findIndex(p => p.id === currentPostId);
  const inFlightRef = useRef(new Set<string>());

  useEffect(() => {
    if (activePostIndex < 0) return;
    const postIdsToFetch: string[] = [];
    for (let offset = -2; offset <= 2; offset++) {
      const idx = activePostIndex + offset;
      if (idx >= 0 && idx < posts.length) {
        const p = posts[idx];
        if (p && !detailMap.has(p.id) && !inFlightRef.current.has(p.id)) {
          postIdsToFetch.push(p.id);
        }
      }
    }

    for (const pid of postIdsToFetch) {
      inFlightRef.current.add(pid);
      void queryClient
        .fetchQuery(postDetailOptions(pid))
        .then(detail => {
          setDetailMap(prev => {
            const next = new Map(prev);
            next.set(pid, detail);
            return next;
          });
        })
        .catch(() => {
          // Transient network failure: keep post in feed, do not treat as deletion
        })
        .finally(() => {
          inFlightRef.current.delete(pid);
        });
    }
  }, [activePostIndex, detailMap, posts, queryClient]);

  // Preload ±1 image always and ±2 if static
  useEffect(() => {
    for (const offset of [-2, -1, 1, 2]) {
      const targetIdx = currentSlideIndex + offset;
      if (targetIdx >= 0 && targetIdx < slides.length) {
        const slide = slides[targetIdx];
        if (slide?.media) {
          if (slide.media.kind === "video") {
            if (slide.media.variants?.small) {
              const img = new Image();
              img.src = mediaUrl(slide.media.variants.small);
            }
          } else {
            const isAnimated = slide.media.animated;
            if (Math.abs(offset) === 1 || !isAnimated) {
              const src = mediaUrl(
                isAnimated
                  ? slide.media.path
                  : (slide.media.variants?.small ?? slide.media.path)
              );
              const img = new Image();
              img.src = src;
            }
          }
        }
      }
    }
  }, [currentSlideIndex, slides]);

  // Handle mid-session deletion: if current slide's post was deleted (detail === null or dropped)
  useEffect(() => {
    if (position && position !== "end" && slides.length > 0) {
      const exists =
        "postId" in position
          ? slides.some(
              s =>
                s.postId === position.postId &&
                s.mediaIndex === position.mediaIndex
            )
          : slides.some(
              s =>
                s.postId === position.after.postId &&
                s.mediaIndex === position.after.mediaIndex
            );
      if (!exists) {
        // Current slide was deleted: clamp to closest valid slide
        const nextIdx = Math.min(slides.length - 1, lastIndexRef.current);
        const nextSlide = slides[nextIdx];
        if (nextSlide) {
          setPosition({
            postId: nextSlide.postId,
            mediaIndex: nextSlide.mediaIndex
          });
        } else {
          setPosition("end");
        }
      }
    }
  }, [position, slides]);

  const { hasNextPage, isFetchingNextPage, fetchNextPage } = activeFeedQuery;
  useEffect(() => {
    if (
      slides.length > 0 &&
      currentSlideIndex >= slides.length - 3 &&
      hasNextPage &&
      !isFetchingNextPage
    ) {
      void fetchNextPage();
    }
  }, [
    currentSlideIndex,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    slides.length
  ]);

  // When an "after" position resolves to an existing slide, anchor to that slide
  useEffect(() => {
    if (position && position !== "end" && "after" in position) {
      const targetSlide = slides[currentSlideIndex];
      if (targetSlide) {
        setPosition({
          postId: targetSlide.postId,
          mediaIndex: targetSlide.mediaIndex
        });
      } else if (!hasNextPage && !isFetchingNextPage) {
        setPosition("end");
      }
    }
  }, [position, currentSlideIndex, slides, hasNextPage, isFetchingNextPage]);

  const slidesRef = useRef(slides);
  slidesRef.current = slides;
  const currentSlideIndexRef = useRef(currentSlideIndex);
  currentSlideIndexRef.current = currentSlideIndex;

  const hasNextPageRef = useRef(hasNextPage);
  hasNextPageRef.current = hasNextPage;
  const isFetchingNextPageRef = useRef(isFetchingNextPage);
  isFetchingNextPageRef.current = isFetchingNextPage;
  const fetchNextPageRef = useRef(fetchNextPage);
  fetchNextPageRef.current = fetchNextPage;

  const go = useCallback((dir: 1 | -1) => {
    const allSlides = slidesRef.current;
    const curIndex = currentSlideIndexRef.current;
    const targetIndex = curIndex + dir;

    if (targetIndex < 0) {
      setBounceRequest({ dir: 1, timestamp: Date.now() });
      return;
    }
    if (targetIndex > allSlides.length) {
      setBounceRequest({ dir: -1, timestamp: Date.now() });
      return;
    }

    const prevSlide = allSlides[curIndex] ?? null;
    const nextSlide = allSlides[targetIndex] ?? null;
    const kind = determineTransitionKind(prevSlide, nextSlide);

    if (targetIndex === allSlides.length) {
      if (!hasNextPageRef.current) {
        setPosition("end");
      } else if (prevSlide) {
        setPosition({
          after: {
            postId: prevSlide.postId,
            mediaIndex: prevSlide.mediaIndex
          }
        });
        if (!isFetchingNextPageRef.current) {
          void fetchNextPageRef.current();
        }
      } else {
        setPosition("end");
      }
    } else if (nextSlide) {
      setPosition({
        postId: nextSlide.postId,
        mediaIndex: nextSlide.mediaIndex
      });
    }

    setTransitionRequest({
      dir,
      kind,
      timestamp: Date.now()
    });
    setBounceRequest(null);
  }, []);

  const isFeedLoading = activeFeedQuery.isLoading;
  const isAtEnd = calculateIsAtEnd({
    isFeedLoading,
    slideCount: slides.length,
    currentSlideIndex,
    hasNextPage: Boolean(activeFeedQuery.hasNextPage)
  });

  const feedError =
    slides.length === 0 && activeFeedQuery.isError
      ? activeFeedQuery.error
      : null;

  return {
    currentSlideIndex,
    currentSlide,
    currentPost: currentSlide?.post ?? null,
    isAtEnd,
    isFeedLoading,
    missingUsername,
    feedError,
    commentsQueue,
    transitionRequest,
    bounceRequest,
    go,
    handleNeedMoreComments
  };
}
