import { useCallback, useEffect, useRef, useState } from "react";

import { cn } from "cn";
import { ChevronLeft, ChevronRight, Volume2, VolumeX } from "lucide-react";

import { mediaUrl } from "@/frontend/lib/media";

import { EASE } from "../constants";
import type { ImmersiveSlideRef } from "../helpers";

type ImmersiveStageProps = {
  currentSlide: ImmersiveSlideRef | null;
  transitionRequest: {
    dir: 1 | -1;
    kind: "within" | "cross" | "none";
    timestamp: number;
  };
  bounceRequest: {
    dir: 1 | -1;
    timestamp: number;
  } | null;
  hasRows: boolean;
  isHoldingClean: boolean;
  isVideoPaused: boolean;
  shouldLoopVideo: boolean;
  showChevrons: boolean;
  onNavigate: (dir: 1 | -1) => void;
  children?: React.ReactNode;
};

function retire(
  node: HTMLElement,
  to: Keyframe,
  opts: KeyframeAnimationOptions
) {
  const cs = getComputedStyle(node);
  const from = { transform: cs.transform, opacity: cs.opacity };
  node.getAnimations().forEach(a => a.cancel());
  const drop = () => node.remove();
  node
    .animate([from, to], { ...opts, fill: "forwards" })
    .finished.then(drop, drop);
}

function pauseImmersiveVideos(container: HTMLElement | null) {
  if (!container) return;
  container.querySelectorAll("video").forEach(v => {
    v.pause();
  });
}

function makeSlideNode(
  slide: ImmersiveSlideRef | null,
  onVideoError: (video: HTMLVideoElement) => void
): HTMLElement | null {
  if (!slide) return null;

  const d = document.createElement("div");
  d.className = "absolute inset-0 overflow-hidden pointer-events-none";
  d.dataset.slideKey = `${slide.postId}:${slide.mediaIndex}`;
  d.dataset.hasMedia = slide.media ? "1" : "0";
  d.dataset.mediaPath = slide.media?.path ?? slide.placeholder ?? "";

  if (slide.media) {
    if (slide.media.kind === "video") {
      const video = document.createElement("video");
      const hasPoster = Boolean(slide.media.variants?.small);
      video.src = mediaUrl(slide.media.path);
      video.playsInline = true;
      video.preload = hasPoster ? "metadata" : "auto";
      video.draggable = false;
      video.className =
        "block size-full object-contain select-none pointer-events-none";

      video.style.opacity = "0";
      d.append(video);

      let posterLayer: HTMLImageElement | null = null;
      if (slide.media.variants?.small) {
        video.poster = mediaUrl(slide.media.variants.small);
        posterLayer = document.createElement("img");
        posterLayer.src = mediaUrl(slide.media.variants.small);
        posterLayer.className =
          "absolute inset-0 size-full object-contain pointer-events-none select-none";
        posterLayer.draggable = false;
        posterLayer.alt = "";
        d.append(posterLayer);
      }

      const reveal = () => {
        video.style.opacity = "1";
        if (posterLayer) {
          posterLayer.remove();
          posterLayer = null;
        }
      };

      if (hasPoster) {
        if (video.readyState >= 1) {
          reveal();
        } else {
          video.addEventListener("loadedmetadata", reveal, { once: true });
        }
      } else if (video.readyState >= 2) {
        reveal();
      } else {
        video.addEventListener("loadeddata", reveal, { once: true });
      }

      video.addEventListener("error", () => {
        if (posterLayer) {
          posterLayer.remove();
          posterLayer = null;
        }
        onVideoError(video);
        const errBox = document.createElement("div");
        errBox.className =
          "absolute inset-0 flex flex-col items-center justify-center bg-black/85 p-4 text-center text-sm font-medium text-white select-none pointer-events-none";
        errBox.textContent = "This device can't play this video.";
        d.append(errBox);
      });
    } else {
      const img = new Image();
      const isAnimated = slide.media.animated;
      img.src = mediaUrl(
        isAnimated
          ? slide.media.path
          : (slide.media.variants?.small ?? slide.media.path)
      );
      img.draggable = false;
      img.decoding = "async";
      img.alt = `Photo ${slide.mediaIndex + 1} of ${slide.totalMedia} by ${
        slide.post.author.name
      }`;
      img.className = "block size-full object-contain select-none";
      d.append(img);
    }
  } else if (slide.placeholder) {
    const img = new Image();
    img.src = slide.placeholder;
    img.alt = "";
    img.draggable = false;
    img.className = "block size-full object-contain select-none blur-md";
    d.append(img);
  }

  return d;
}

export function ImmersiveStage({
  currentSlide,
  transitionRequest,
  bounceRequest,
  hasRows,
  isHoldingClean,
  isVideoPaused,
  shouldLoopVideo,
  showChevrons,
  onNavigate,
  children
}: ImmersiveStageProps) {
  const slidesContainerRef = useRef<HTMLDivElement | null>(null);
  const lastTimestampRef = useRef<number>(transitionRequest.timestamp);
  const activeVideoRef = useRef<HTMLVideoElement | null>(null);
  const userMutedRef = useRef<boolean | null>(null);
  const [effectiveMuted, setEffectiveMuted] = useState(false);
  const [videoError, setVideoError] = useState(false);

  const shouldLoopVideoRef = useRef(shouldLoopVideo);
  shouldLoopVideoRef.current = shouldLoopVideo;
  const isVideoPausedRef = useRef(isVideoPaused);
  isVideoPausedRef.current = isVideoPaused;
  const onNavigateRef = useRef(onNavigate);
  onNavigateRef.current = onNavigate;

  const playVideoWithFallback = useCallback(
    (video: HTMLVideoElement, targetMuted: boolean) => {
      video.muted = targetMuted;
      setEffectiveMuted(targetMuted);

      const playPromise = video.play();
      if (playPromise !== undefined) {
        playPromise.catch(err => {
          if (activeVideoRef.current !== video) return;
          if (!targetMuted && (err as Error)?.name === "NotAllowedError") {
            video.muted = true;
            setEffectiveMuted(true);
            video.play().catch(() => {});
          }
        });
      }
    },
    []
  );

  const handleToggleMute = useCallback(() => {
    const video = activeVideoRef.current;
    const nextMuted = !(video ? video.muted : effectiveMuted);
    userMutedRef.current = nextMuted;
    if (video) {
      video.muted = nextMuted;
    }
    setEffectiveMuted(nextMuted);
  }, [effectiveMuted]);

  const handleVideoError = useCallback((video: HTMLVideoElement) => {
    if (activeVideoRef.current === video) {
      setVideoError(true);
    }
  }, []);

  const activateSlideVideo = useCallback(
    (slideNode: HTMLElement | null) => {
      setVideoError(false);
      const video = slideNode?.querySelector("video") ?? null;
      activeVideoRef.current = video;
      if (!video) return;

      video.addEventListener("ended", () => {
        if (activeVideoRef.current !== video) return;
        if (shouldLoopVideoRef.current) {
          video.currentTime = 0;
          void video.play().catch(() => {});
        } else {
          onNavigateRef.current(1);
        }
      });

      const targetMuted = userMutedRef.current ?? false;
      if (!isVideoPausedRef.current) {
        playVideoWithFallback(video, targetMuted);
      } else {
        video.muted = targetMuted;
        setEffectiveMuted(targetMuted);
      }
    },
    [playVideoWithFallback]
  );

  // Handle slide transitions via WAAPI and sync slide content on data updates
  useEffect(() => {
    const slidesEl = slidesContainerRef.current;
    if (!slidesEl) return;

    const isTransition =
      lastTimestampRef.current !== transitionRequest.timestamp;
    lastTimestampRef.current = transitionRequest.timestamp;

    if (isTransition) {
      const incoming = makeSlideNode(currentSlide, handleVideoError);
      const { dir, kind } = transitionRequest;

      const outgoing = [...slidesEl.children]
        .filter(n => !(n as HTMLElement).dataset.retiring)
        .pop() as HTMLElement | null;

      if (incoming) {
        slidesEl.append(incoming);
      }
      activateSlideVideo(incoming);

      if (kind === "none") {
        for (const n of [...slidesEl.children]) {
          if (n !== incoming) {
            pauseImmersiveVideos(n as HTMLElement);
            n.remove();
          }
        }
        return;
      }

      if (outgoing) {
        outgoing.dataset.retiring = "1";
        pauseImmersiveVideos(outgoing);
      }

      const reduceMotion = window.matchMedia(
        "(prefers-reduced-motion: reduce)"
      ).matches;

      if (reduceMotion) {
        incoming?.animate([{ opacity: 0 }, { opacity: 1 }], {
          duration: 160
        });
        if (outgoing) {
          retire(
            outgoing,
            { transform: "none", opacity: 0 },
            { duration: 160 }
          );
        }
        return;
      }

      if (kind === "within") {
        incoming?.animate(
          [{ transform: `translateX(${dir * 100}%)` }, { transform: "none" }],
          { duration: 340, easing: EASE }
        );
        if (outgoing) {
          retire(
            outgoing,
            { transform: `translateX(${-dir * 100}%)`, opacity: 1 },
            { duration: 340, easing: EASE }
          );
        }
      } else {
        incoming?.animate(
          [
            {
              transform: `translateY(${dir * 9}%) scale(0.97)`,
              opacity: 0
            },
            { transform: "none", opacity: 1 }
          ],
          { duration: 460, easing: EASE }
        );
        if (outgoing) {
          retire(
            outgoing,
            {
              transform: `translateY(${-dir * 5}%) scale(0.97)`,
              opacity: 0
            },
            { duration: 300, easing: "cubic-bezier(.4,0,1,1)" }
          );
        }
      }
      return;
    }

    // Not a navigation transition: content/data change, initial load, mid-session deletion, or detail loaded
    const outgoing = [...slidesEl.children]
      .filter(n => !(n as HTMLElement).dataset.retiring)
      .pop() as HTMLElement | null;

    if (!currentSlide) {
      activateSlideVideo(null);
      for (const n of [...slidesEl.children]) {
        (n as HTMLElement).getAnimations().forEach(a => a.cancel());
        pauseImmersiveVideos(n as HTMLElement);
        n.remove();
      }
      return;
    }

    const currentKey = `${currentSlide.postId}:${currentSlide.mediaIndex}`;
    const outgoingKey = outgoing?.dataset.slideKey;

    if (!outgoing) {
      const incoming = makeSlideNode(currentSlide, handleVideoError);
      if (incoming) {
        slidesEl.append(incoming);
      }
      activateSlideVideo(incoming);
      return;
    }

    if (outgoingKey === currentKey) {
      // Same slide: check if media upgraded from placeholder or path changed
      const hadMedia = outgoing.dataset.hasMedia === "1";
      const nowHasMedia = Boolean(currentSlide.media);
      const mediaPath = outgoing.dataset.mediaPath;
      const currentMediaPath =
        currentSlide.media?.path ?? currentSlide.placeholder ?? "";

      if ((!hadMedia && nowHasMedia) || mediaPath !== currentMediaPath) {
        const incoming = makeSlideNode(currentSlide, handleVideoError);
        if (incoming) {
          pauseImmersiveVideos(outgoing);
          outgoing.getAnimations().forEach(a => a.cancel());
          outgoing.replaceWith(incoming);
          activateSlideVideo(incoming);
        }
      }
      return;
    }

    // Different slide without navigation (e.g. deletion shift, feed repopulation)
    const incoming = makeSlideNode(currentSlide, handleVideoError);
    pauseImmersiveVideos(outgoing);
    outgoing.getAnimations().forEach(a => a.cancel());
    if (incoming) {
      outgoing.replaceWith(incoming);
      activateSlideVideo(incoming);
    } else {
      outgoing.remove();
      activateSlideVideo(null);
    }
  }, [currentSlide, transitionRequest, activateSlideVideo, handleVideoError]);

  useEffect(() => {
    const video = activeVideoRef.current;
    if (!video) return;
    if (isVideoPaused) {
      video.pause();
    } else if (video.paused && !video.error) {
      playVideoWithFallback(video, userMutedRef.current ?? video.muted);
    }
  }, [isVideoPaused, playVideoWithFallback]);

  useEffect(() => {
    const slidesEl = slidesContainerRef.current;
    return () => {
      activeVideoRef.current = null;
      pauseImmersiveVideos(slidesEl);
    };
  }, []);

  // Handle boundary bounce
  useEffect(() => {
    if (!bounceRequest) return;
    const slidesEl = slidesContainerRef.current;
    if (!slidesEl) return;
    const reduceMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    if (reduceMotion) return;

    const anim = slidesEl.animate(
      [
        { transform: "none" },
        { transform: `translateX(${bounceRequest.dir * 16}px)` },
        { transform: "none" }
      ],
      { duration: 280, easing: "ease-out" }
    );

    return () => {
      anim.cancel();
    };
  }, [bounceRequest]);

  const isVideoSlide = currentSlide?.media?.kind === "video";

  return (
    <div className="absolute inset-0 overflow-hidden bg-black select-none">
      <div ref={slidesContainerRef} className="absolute inset-0" />
      {/* Bottom scrim under comments (active only while rows exist and not holding clean) */}
      <div
        className={cn(
          "absolute inset-x-0 bottom-0 z-10 pointer-events-none h-[52cqh] md:h-[58cqh] bg-linear-to-t from-black/45 to-transparent transition-opacity duration-500",
          hasRows && !isHoldingClean ? "opacity-100" : "opacity-0"
        )}
      />

      {isVideoSlide && !videoError && (
        <button
          type="button"
          tabIndex={-1}
          aria-label={effectiveMuted ? "Unmute video" : "Mute video"}
          onClick={e => {
            e.stopPropagation();
            (e.currentTarget as HTMLElement).blur();
            handleToggleMute();
          }}
          className={cn(
            "absolute bottom-[calc(1rem+env(safe-area-inset-bottom))] right-3 md:right-5 z-20 size-10 rounded-full bg-black/60 hover:bg-black/80 text-white grid place-items-center cursor-pointer shadow-md backdrop-blur-md transition-opacity duration-200",
            isHoldingClean
              ? "opacity-0 pointer-events-none"
              : "opacity-100 pointer-events-auto"
          )}
        >
          {effectiveMuted ? (
            <VolumeX className="size-5" aria-hidden="true" />
          ) : (
            <Volume2 className="size-5" aria-hidden="true" />
          )}
        </button>
      )}

      <button
        type="button"
        tabIndex={-1}
        aria-label="Previous photo"
        onClick={e => {
          e.stopPropagation();
          (e.currentTarget as HTMLElement).blur();
          onNavigate(-1);
        }}
        className={cn(
          "absolute left-3 md:left-5 top-1/2 -translate-y-1/2 z-20 size-11 rounded-full bg-black/35 hover:bg-black/60 text-white grid place-items-center cursor-pointer transition-opacity duration-200",
          showChevrons && !isHoldingClean
            ? "opacity-100 pointer-events-auto"
            : "opacity-0 pointer-events-none"
        )}
      >
        <ChevronLeft className="size-5.5" aria-hidden="true" />
      </button>

      <button
        type="button"
        tabIndex={-1}
        aria-label="Next photo"
        onClick={e => {
          e.stopPropagation();
          (e.currentTarget as HTMLElement).blur();
          onNavigate(1);
        }}
        className={cn(
          "absolute right-3 md:right-5 top-1/2 -translate-y-1/2 z-20 size-11 rounded-full bg-black/35 hover:bg-black/60 text-white grid place-items-center cursor-pointer transition-opacity duration-200",
          showChevrons && !isHoldingClean
            ? "opacity-100 pointer-events-auto"
            : "opacity-0 pointer-events-none"
        )}
      >
        <ChevronRight className="size-5.5" aria-hidden="true" />
      </button>

      {children}
    </div>
  );
}
