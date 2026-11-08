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

function makeSlideNode(slide: ImmersiveSlideRef | null): HTMLElement | null {
  if (!slide) return null;

  const d = document.createElement("div");
  d.className = "absolute inset-0 grid place-items-center pointer-events-none";
  d.dataset.slideKey = `${slide.postId}:${slide.mediaIndex}`;
  d.dataset.hasMedia = slide.media ? "1" : "0";
  d.dataset.mediaPath = slide.media?.path ?? slide.placeholder ?? "";

  if (slide.media) {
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

      if (incoming) slidesEl.append(incoming);

      if (kind === "none") {
        for (const n of [...slidesEl.children]) {
          if (n !== incoming) n.remove();
        }
        return;
      }

      if (outgoing) outgoing.dataset.retiring = "1";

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
        n.remove();
      }
      return;
    }

    const currentKey = `${currentSlide.postId}:${currentSlide.mediaIndex}`;
    const outgoingKey = outgoing?.dataset.slideKey;

    if (!outgoing) {
      const incoming = makeSlideNode(currentSlide);
      if (incoming) slidesEl.append(incoming);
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
          outgoing.getAnimations().forEach(a => a.cancel());
          outgoing.replaceWith(incoming);
        }
      }
      return;
    }

    // Different slide without navigation (e.g. deletion shift, feed repopulation)
    const incoming = makeSlideNode(currentSlide);
    outgoing.getAnimations().forEach(a => a.cancel());
    if (incoming) {
      outgoing.replaceWith(incoming);
    } else {
      outgoing.remove();
    }
  }, [currentSlide, transitionRequest]);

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
      <div ref={slidesContainerRef} className="absolute inset-0" />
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
