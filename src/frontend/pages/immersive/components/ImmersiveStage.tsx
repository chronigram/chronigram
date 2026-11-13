import { useEffect, useRef } from "react";

import { cn } from "cn";
import { ChevronLeft, ChevronRight } from "lucide-react";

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

function createImmersiveUnmuteControl(video: HTMLVideoElement): HTMLElement {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className =
    "unmute-ctrl absolute bottom-16 right-4 z-30 size-10 rounded-full bg-black/60 hover:bg-black/80 text-white grid place-items-center cursor-pointer pointer-events-auto shadow-md backdrop-blur-md transition-opacity";

  const renderIcon = () => {
    btn.setAttribute("aria-label", video.muted ? "Unmute video" : "Mute video");
    btn.innerHTML = video.muted
      ? `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="22" x2="16" y1="9" y2="15"/><line x1="16" x2="22" y1="9" y2="15"/></svg>`
      : `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>`;
  };

  renderIcon();

  btn.addEventListener("click", e => {
    e.stopPropagation();
    e.preventDefault();
    video.muted = !video.muted;
    renderIcon();
  });

  video.addEventListener("volumechange", renderIcon);
  return btn;
}

function startImmersiveVideo(slideNode: HTMLElement | null) {
  if (!slideNode) return;
  const video = slideNode.querySelector("video");
  if (!video) return;

  // On opening onto a video, or navigating to one, call play() unmuted inside the gesture chain
  video.muted = false;
  const playPromise = video.play();
  if (playPromise !== undefined) {
    playPromise.catch(err => {
      // On NotAllowedError, retry muted and show the unmute control
      if ((err as Error)?.name === "NotAllowedError") {
        video.muted = true;
        video.play().catch(() => {});
        const unmuteBtn = createImmersiveUnmuteControl(video);
        slideNode.append(unmuteBtn);
      }
    });
  }
}

function pauseImmersiveVideos(container: HTMLElement | null) {
  if (!container) return;
  container.querySelectorAll("video").forEach(v => {
    v.pause();
  });
}

function makeSlideNode(slide: ImmersiveSlideRef | null): HTMLElement | null {
  if (!slide) return null;

  const d = document.createElement("div");
  d.className = "absolute inset-0 grid place-items-center pointer-events-none";
  d.dataset.slideKey = `${slide.postId}:${slide.mediaIndex}`;
  d.dataset.hasMedia = slide.media ? "1" : "0";
  d.dataset.mediaPath = slide.media?.path ?? slide.placeholder ?? "";

  if (slide.media) {
    if (slide.media.kind === "video") {
      const video = document.createElement("video");
      video.src = mediaUrl(slide.media.path);
      video.controls = true;
      video.playsInline = true;
      video.preload = "metadata";
      video.draggable = false;
      video.className =
        "block max-w-full max-h-full w-auto h-auto object-contain select-none pointer-events-auto";
      if (slide.media.width && slide.media.height) {
        video.style.aspectRatio = `${slide.media.width} / ${slide.media.height}`;
      }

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

      if (video.readyState >= 1) {
        reveal();
      } else {
        video.addEventListener("loadedmetadata", reveal, { once: true });
      }

      if (!slide.media.variants?.small) {
        const placeholder = document.createElement("div");
        placeholder.className =
          "absolute inset-0 flex items-center justify-center bg-zinc-900 text-zinc-500 pointer-events-none";
        placeholder.innerHTML = `<div class="rounded-full bg-black/60 p-4 text-white shadow-md backdrop-blur-md"><svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="translate-x-0.5"><polygon points="6 3 20 12 6 21 6 3"/></svg></div>`;
        d.append(placeholder);

        video.addEventListener(
          "play",
          () => {
            placeholder.remove();
          },
          { once: true }
        );
      }

      video.addEventListener("error", () => {
        if (posterLayer) {
          posterLayer.remove();
          posterLayer = null;
        }
        const errBox = document.createElement("div");
        errBox.className =
          "absolute inset-0 flex flex-col items-center justify-center bg-black/85 p-4 text-center text-sm font-medium text-white select-none pointer-events-auto";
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
      img.className =
        "block max-w-full max-h-full w-auto h-auto object-contain select-none";
      if (slide.media.width && slide.media.height) {
        img.style.aspectRatio = `${slide.media.width} / ${slide.media.height}`;
      }
      d.append(img);
    }
  } else if (slide.placeholder) {
    const img = new Image();
    img.src = slide.placeholder;
    img.alt = "";
    img.draggable = false;
    img.className =
      "block max-w-full max-h-full w-auto h-auto object-contain select-none blur-md";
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
  showChevrons,
  onNavigate,
  children
}: ImmersiveStageProps) {
  const slidesContainerRef = useRef<HTMLDivElement | null>(null);
  const lastTimestampRef = useRef<number>(transitionRequest.timestamp);

  // Handle slide transitions via WAAPI and sync slide content on data updates
  useEffect(() => {
    const slidesEl = slidesContainerRef.current;
    if (!slidesEl) return;

    const isTransition =
      lastTimestampRef.current !== transitionRequest.timestamp;
    lastTimestampRef.current = transitionRequest.timestamp;

    if (isTransition) {
      const incoming = makeSlideNode(currentSlide);
      const { dir, kind } = transitionRequest;

      const outgoing = [...slidesEl.children]
        .filter(n => !(n as HTMLElement).dataset.retiring)
        .pop() as HTMLElement | null;

      if (incoming) {
        slidesEl.append(incoming);
        startImmersiveVideo(incoming);
      }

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
      const incoming = makeSlideNode(currentSlide);
      if (incoming) {
        slidesEl.append(incoming);
        startImmersiveVideo(incoming);
      }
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
        const incoming = makeSlideNode(currentSlide);
        if (incoming) {
          pauseImmersiveVideos(outgoing);
          outgoing.getAnimations().forEach(a => a.cancel());
          outgoing.replaceWith(incoming);
          startImmersiveVideo(incoming);
        }
      }
      return;
    }

    // Different slide without navigation (e.g. deletion shift, feed repopulation)
    const incoming = makeSlideNode(currentSlide);
    pauseImmersiveVideos(outgoing);
    outgoing.getAnimations().forEach(a => a.cancel());
    if (incoming) {
      outgoing.replaceWith(incoming);
      startImmersiveVideo(incoming);
    } else {
      outgoing.remove();
    }
  }, [currentSlide, transitionRequest]);

  useEffect(() => {
    const slidesEl = slidesContainerRef.current;
    return () => {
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

  return (
    <div className="absolute inset-0 overflow-hidden bg-black select-none">
      <div
        ref={slidesContainerRef}
        className={cn(
          "absolute inset-0",
          isHoldingClean &&
            "[&_.unmute-ctrl]:opacity-0 [&_.unmute-ctrl]:pointer-events-none"
        )}
      />
      {/* Bottom scrim under comments (active only while rows exist and not holding clean) */}
      <div
        className={cn(
          "absolute inset-x-0 bottom-0 z-10 pointer-events-none h-[52cqh] md:h-[58cqh] bg-linear-to-t from-black/45 to-transparent transition-opacity duration-500",
          hasRows && !isHoldingClean ? "opacity-100" : "opacity-0"
        )}
      />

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
