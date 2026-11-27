import { useCallback, useEffect, useRef, useState } from "react";

import { cn } from "cn";
import { Navigate, useNavigate } from "react-router";

import { executeBackNavigation } from "@/frontend/components/layout/back-navigation";
import { useWakeLock } from "@/frontend/hooks/useWakeLock";
import { formatRelativeTime } from "@/frontend/lib/date";

import { CaptionReader } from "./components/CaptionReader";
import { EndSlate } from "./components/EndSlate";
import { ImmersiveChrome } from "./components/ImmersiveChrome";
import { ImmersiveStage } from "./components/ImmersiveStage";
import { ImmersiveStream } from "./components/ImmersiveStream";
import { CHEVRON_IDLE_MS } from "./constants";
import { useDriftStream } from "./hooks/useDriftStream";
import { useImmersiveFeed } from "./hooks/useImmersiveFeed";
import { usePressGestures } from "./hooks/usePressGestures";

export function ImmersivePage() {
  const navigate = useNavigate();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const maskRef = useRef<HTMLDivElement | null>(null);

  const {
    currentSlide,
    currentPost,
    isAtEnd,
    isFeedLoading,
    missingUsername,
    feedError,
    commentsQueue,
    transitionRequest,
    bounceRequest,
    go,
    handleNeedMoreComments
  } = useImmersiveFeed();

  const { hasRows, isVideoPaused, shouldLoopVideo, setPause, togglePauseKey } =
    useDriftStream({
      trackRef,
      maskRef,
      queue: commentsQueue,
      currentPostId: currentPost?.id ?? null,
      onNeedMoreComments: handleNeedMoreComments
    });

  const handleNavigate = useCallback(
    (dir: 1 | -1) => {
      setPause("key", false);
      go(dir);
    },
    [go, setPause]
  );

  const [isCaptionOpen, setIsCaptionOpen] = useState(false);

  const openCaption = useCallback(() => {
    if (!currentPost || !currentPost.caption.trim()) return;
    setIsCaptionOpen(true);
    setPause("reader", true);
  }, [currentPost, setPause]);

  const closeCaption = useCallback(() => {
    setIsCaptionOpen(false);
    setPause("reader", false);
  }, [setPause]);

  const currentSlideKey = currentSlide
    ? `${currentSlide.postId}:${currentSlide.mediaIndex}`
    : null;

  useEffect(() => {
    closeCaption();
    setPause("key", false);
  }, [currentSlideKey, closeCaption, setPause]);

  const { isHoldingClean } = usePressGestures({
    containerRef,
    hasRows,
    onNavigate: handleNavigate,
    onOpenCaption: openCaption,
    onPauseChange: setPause
  });

  useWakeLock();

  useEffect(() => {
    if (document.fullscreenEnabled && !document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
    }
    return () => {
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      }
    };
  }, []);

  const handleExit = useCallback(() => {
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    }
    executeBackNavigation({
      navigate,
      historyState: window.history.state,
      backFallback: "/"
    });
  }, [navigate]);

  const [showChevrons, setShowChevrons] = useState(false);
  const chevronTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    function handlePointerMove(e: PointerEvent) {
      if (e.pointerType !== "mouse") return;
      setShowChevrons(true);
      if (chevronTimerRef.current) clearTimeout(chevronTimerRef.current);
      chevronTimerRef.current = setTimeout(() => {
        setShowChevrons(false);
      }, CHEVRON_IDLE_MS);
    }

    function handlePointerLeave(e: PointerEvent) {
      if (e.pointerType === "mouse") {
        if (chevronTimerRef.current) clearTimeout(chevronTimerRef.current);
        setShowChevrons(false);
      }
    }

    el.addEventListener("pointermove", handlePointerMove);
    el.addEventListener("pointerleave", handlePointerLeave);

    return () => {
      if (chevronTimerRef.current) clearTimeout(chevronTimerRef.current);
      el.removeEventListener("pointermove", handlePointerMove);
      el.removeEventListener("pointerleave", handlePointerLeave);
    };
  }, []);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (isCaptionOpen) {
        if (e.key === "Escape") {
          e.preventDefault();
          closeCaption();
        }
        return;
      }

      if (e.key === "ArrowRight") {
        e.preventDefault();
        handleNavigate(1);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        handleNavigate(-1);
      } else if (e.key === " ") {
        const isInteractive = (e.target as HTMLElement | null)?.closest(
          'button, input, textarea, [role="button"]'
        );
        if (!isInteractive) {
          e.preventDefault();
          togglePauseKey();
        }
      } else if (e.key === "Escape") {
        e.preventDefault();
        handleExit();
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [closeCaption, handleExit, handleNavigate, isCaptionOpen, togglePauseKey]);

  if (missingUsername) {
    return (
      <Navigate to={`/u/${encodeURIComponent(missingUsername)}`} replace />
    );
  }

  const timeAgoText = currentPost
    ? `${formatRelativeTime(currentPost.createdAt)} ago`
    : "";

  return (
    <div
      ref={containerRef}
      className={cn(
        "fixed inset-0 z-60 bg-black text-white select-none touch-none overflow-hidden @container-size",
        !showChevrons && "cursor-none"
      )}
    >
      <ImmersiveStage
        currentSlide={currentSlide}
        transitionRequest={transitionRequest}
        bounceRequest={bounceRequest}
        hasRows={hasRows}
        isHoldingClean={isHoldingClean}
        isVideoPaused={isVideoPaused}
        shouldLoopVideo={shouldLoopVideo}
        showChevrons={showChevrons}
        onNavigate={handleNavigate}
      >
        {isAtEnd && <EndSlate error={feedError} />}

        <ImmersiveChrome
          post={isAtEnd || isFeedLoading ? null : currentPost}
          mediaIndex={currentSlide?.mediaIndex ?? 0}
          totalMedia={currentSlide?.totalMedia ?? 1}
          timeAgoText={timeAgoText}
          isHoldingClean={isHoldingClean}
          onOpenCaption={openCaption}
          onExit={handleExit}
        />

        <ImmersiveStream
          maskRef={maskRef}
          trackRef={trackRef}
          isHoldingClean={isHoldingClean}
          hidden={isAtEnd || isFeedLoading}
        />

        <CaptionReader
          isOpen={isCaptionOpen}
          onClose={closeCaption}
          post={currentPost}
          timeAgoText={timeAgoText}
        />
      </ImmersiveStage>
    </div>
  );
}
