import { useCallback, useEffect, useRef, useState } from "react";

import { mediaUrl } from "@/frontend/lib/media";
import { initials } from "@/frontend/lib/string";

import { DRIFT_PX_S, FIRST_DELAY_MS } from "../constants";
import {
  avatarTint,
  calculateDriftAdvance,
  type ImmersivePauseReason,
  isRowOutOfMask,
  shouldLoopVideoOnEnd,
  shouldPauseVideo
} from "../helpers";

export type StreamComment = {
  id: string;
  author: {
    id: string;
    name: string;
    username?: string | null;
    avatar?: {
      variants?: { thumb?: string } | null;
      path: string;
    } | null;
  };
  body: string;
  media?: {
    src: string;
    w: number;
    h: number;
  } | null;
};

type UseDriftStreamOptions = {
  trackRef: React.RefObject<HTMLDivElement | null>;
  maskRef: React.RefObject<HTMLDivElement | null>;
  queue: StreamComment[];
  currentPostId: string | null;
  onNeedMoreComments?: () => void;
};

function makeRow(msg: StreamComment): HTMLElement {
  const row = document.createElement("div");
  row.className = "stream-row flex w-full items-start gap-2";

  // Avatar
  const av = document.createElement("span");
  av.className =
    "mt-px grid size-[26px] shrink-0 place-items-center overflow-hidden rounded-full bg-[#3a3a40] text-[10px] font-semibold text-white";
  if (msg.author.avatar?.variants?.thumb) {
    const img = new Image();
    img.className = "block size-full object-cover";
    img.src = mediaUrl(msg.author.avatar.variants.thumb);
    img.alt = "";
    img.draggable = false;
    av.append(img);
  } else {
    av.textContent = initials(msg.author.name);
    av.style.backgroundColor = avatarTint(msg.author.name);
  }
  row.append(av);

  // Bubble
  const bubble = document.createElement("div");
  bubble.className =
    "pointer-events-auto min-w-0 max-w-[300px] rounded-2xl bg-black/50 pt-1.5 px-[11px] pb-[7px] md:max-w-[340px]";

  // Who
  const who = document.createElement("div");
  who.className =
    "flex items-center gap-1.5 text-xs font-semibold leading-[1.3] text-white/70";
  const nameSpan = document.createElement("span");
  nameSpan.className = "min-w-0 truncate";
  nameSpan.textContent = msg.author.name;
  who.append(nameSpan);
  bubble.append(who);

  // Body
  if (msg.body && msg.body.trim()) {
    const body = document.createElement("div");
    body.className =
      "mt-px line-clamp-5 overflow-hidden text-sm leading-[1.38] text-white whitespace-pre-line wrap-anywhere";
    body.textContent = msg.body;
    bubble.append(body);
  }

  // Media
  if (msg.media) {
    const img = new Image();
    img.className =
      "mt-[5px] block h-[84px] w-auto max-w-full rounded-[10px] bg-white/[6%] object-cover md:h-28";
    img.src = msg.media.src;
    img.alt = "";
    img.draggable = false;
    img.style.aspectRatio = `${msg.media.w} / ${msg.media.h}`;
    bubble.append(img);
  }

  row.append(bubble);
  return row;
}

function dwell(msg: StreamComment) {
  const chars = (msg.body?.length ?? 0) + (msg.media ? 40 : 0);
  return Math.min(7000, Math.max(1600, 900 + 50 * chars));
}

export function useDriftStream({
  trackRef,
  maskRef,
  queue,
  currentPostId,
  onNeedMoreComments
}: UseDriftStreamOptions) {
  const [hasRows, setHasRows] = useState(false);
  const [isVideoPaused, setIsVideoPaused] = useState(false);
  const [shouldLoopVideo, setShouldLoopVideo] = useState(false);
  const pausesRef = useRef<Set<ImmersivePauseReason>>(new Set());

  const streamStateRef = useRef({
    qi: 0,
    ty: 0,
    nextAt: 0,
    pruneAt: 0,
    gen: 0,
    resetting: false
  });

  const vclockRef = useRef(0);
  const lastTimeRef = useRef(performance.now());
  const queueRef = useRef(queue);
  queueRef.current = queue;

  const onNeedMoreRef = useRef(onNeedMoreComments);
  onNeedMoreRef.current = onNeedMoreComments;

  const syncDerivedPauseState = useCallback(() => {
    const nextPaused = shouldPauseVideo(pausesRef.current);
    const nextLoop = shouldLoopVideoOnEnd(pausesRef.current);
    setIsVideoPaused(prev => (prev === nextPaused ? prev : nextPaused));
    setShouldLoopVideo(prev => (prev === nextLoop ? prev : nextLoop));
  }, []);

  const setPause = useCallback(
    (reason: ImmersivePauseReason, on: boolean) => {
      if (on) {
        pausesRef.current.add(reason);
      } else {
        pausesRef.current.delete(reason);
      }
      syncDerivedPauseState();
    },
    [syncDerivedPauseState]
  );

  const togglePauseKey = useCallback(() => {
    if (pausesRef.current.has("key")) {
      pausesRef.current.delete("key");
    } else {
      pausesRef.current.add("key");
    }
    syncDerivedPauseState();
  }, [syncDerivedPauseState]);

  useEffect(() => {
    function handleVisibility() {
      setPause("docHidden", document.hidden);
    }
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [setPause]);

  // Restart stream when post changes
  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;

    const stream = streamStateRef.current;
    const gen = ++stream.gen;
    setPause("hover", false);

    const reduceMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;

    const begin = () => {
      if (gen !== stream.gen) return;
      track.getAnimations().forEach(a => a.cancel());
      track.replaceChildren();
      Object.assign(stream, {
        qi: 0,
        ty: 0,
        resetting: false,
        nextAt: vclockRef.current + (reduceMotion ? FIRST_DELAY_MS : 0)
      });
      setHasRows(false);
      track.style.transform = "translate3d(0, 0, 0)";
    };

    if (track.childElementCount > 0) {
      stream.resetting = true;
      track
        .animate([{ opacity: 1 }, { opacity: 0 }], {
          duration: 200,
          easing: "ease-out",
          fill: "forwards"
        })
        .finished.then(begin, begin);
    } else {
      begin();
    }
  }, [currentPostId, setPause, trackRef]);

  // Main rAF animation loop
  useEffect(() => {
    let animId: number;
    const reduceMotionMql = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    );

    function frame(now: number) {
      const dt = Math.min(64, Math.max(0, now - lastTimeRef.current));
      lastTimeRef.current = now;

      const track = trackRef.current;
      const mask = maskRef.current;
      const stream = streamStateRef.current;
      const currentQueue = queueRef.current;

      const reduceMotion = reduceMotionMql.matches;
      const motion = reduceMotion ? "step" : "drift";

      if (track && mask && !stream.resetting) {
        if (pausesRef.current.size === 0) {
          vclockRef.current += dt;
          const vclock = vclockRef.current;

          const prune = () => {
            const H = mask.clientHeight;
            const inset = parseFloat(getComputedStyle(track).bottom) || 0;
            let T = track.offsetHeight;
            while (track.firstElementChild) {
              const r = track.firstElementChild as HTMLElement;
              if (
                !isRowOutOfMask({
                  maskHeight: H,
                  trackBottomInset: inset,
                  ty: stream.ty,
                  trackHeight: T,
                  rowOffsetTop: r.offsetTop,
                  rowOffsetHeight: r.offsetHeight
                })
              ) {
                break;
              }
              r.remove();
              T = track.offsetHeight;
            }
            if (!track.childElementCount && stream.qi >= currentQueue.length) {
              setHasRows(false);
            }
          };

          const append = (msg: StreamComment) => {
            const had = track.childElementCount > 0;
            const row = makeRow(msg);
            track.append(row);
            const gap = had
              ? parseFloat(getComputedStyle(track).rowGap) || 0
              : 0;
            stream.ty += row.offsetHeight + gap;
            if (motion === "step") {
              stream.ty = 0;
            }
            setHasRows(true);
            prune();

            // Check if queue is running low
            if (currentQueue.length - stream.qi < 5 && onNeedMoreRef.current) {
              onNeedMoreRef.current();
            }
          };

          if (motion === "step") {
            if (stream.qi < currentQueue.length && vclock >= stream.nextAt) {
              const msg = currentQueue[stream.qi++];
              if (msg) {
                append(msg);
                stream.nextAt = vclock + dwell(msg);
              }
            }
          } else {
            // Drift mode
            if (!track.childElementCount && stream.qi >= currentQueue.length) {
              stream.ty = 0;
            } else {
              const advance = calculateDriftAdvance({
                dt,
                speedPxPerSec: DRIFT_PX_S,
                pausesCount: pausesRef.current.size
              });
              stream.ty -= advance;
              if (stream.ty <= 0 && stream.qi < currentQueue.length) {
                const nextMsg = currentQueue[stream.qi++];
                if (nextMsg) {
                  append(nextMsg);
                }
              }
              if (vclock >= stream.pruneAt) {
                prune();
                stream.pruneAt = vclock + 250;
              }
            }
          }
        }

        // Render translation
        track.style.transform = `translate3d(0, ${stream.ty.toFixed(2)}px, 0)`;
      }

      animId = requestAnimationFrame(frame);
    }

    animId = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(animId);
    };
  }, [maskRef, trackRef]);

  // Desktop hover pause listeners
  useEffect(() => {
    const mask = maskRef.current;
    if (!mask) return;

    function handlePointerOver(e: PointerEvent) {
      if (e.pointerType === "mouse") {
        const target = e.target as HTMLElement | null;
        setPause("hover", Boolean(target?.closest(".stream-row")));
      }
    }

    function handlePointerLeave(e: PointerEvent) {
      if (e.pointerType === "mouse") {
        setPause("hover", false);
      }
    }

    mask.addEventListener("pointerover", handlePointerOver);
    mask.addEventListener("pointerleave", handlePointerLeave);

    return () => {
      mask.removeEventListener("pointerover", handlePointerOver);
      mask.removeEventListener("pointerleave", handlePointerLeave);
    };
  }, [maskRef, setPause]);

  return {
    hasRows,
    isVideoPaused,
    shouldLoopVideo,
    setPause,
    togglePauseKey
  };
}
