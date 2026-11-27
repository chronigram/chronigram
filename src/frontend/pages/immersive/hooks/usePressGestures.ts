import { useEffect, useRef, useState } from "react";

import { HOLD_MS } from "../constants";
import { classifyGesture } from "../helpers";

type PressState = {
  id: number;
  inStream: boolean;
  onCaption: boolean;
  engaged: boolean;
  timer: ReturnType<typeof setTimeout>;
};

type UsePressGesturesOptions = {
  containerRef: React.RefObject<HTMLElement | null>;
  hasRows: boolean;
  onNavigate: (dir: 1 | -1) => void;
  onOpenCaption: () => void;
  onPauseChange: (reason: "holdClean" | "holdStream", paused: boolean) => void;
};

export function usePressGestures({
  containerRef,
  hasRows,
  onNavigate,
  onOpenCaption,
  onPauseChange
}: UsePressGesturesOptions) {
  const [isHoldingClean, setIsHoldingClean] = useState(false);
  const pressRef = useRef<PressState | null>(null);

  const callbacksRef = useRef({
    hasRows,
    onNavigate,
    onOpenCaption,
    onPauseChange
  });

  useEffect(() => {
    callbacksRef.current = {
      hasRows,
      onNavigate,
      onOpenCaption,
      onPauseChange
    };
  });

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    function handlePointerDown(e: PointerEvent) {
      if (e.button !== 0) return;
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (target.closest("button, .reader, [role='dialog']")) return;

      const { hasRows: rowsExist, onPauseChange: setPause } =
        callbacksRef.current;
      const inStream = Boolean(target.closest(".stream") && rowsExist);
      const onCaption = Boolean(target.closest(".cap"));

      const press: PressState = {
        id: e.pointerId,
        inStream,
        onCaption,
        engaged: false,
        timer: setTimeout(() => {
          if (pressRef.current !== press) return;
          press.engaged = true;
          setPause(press.inStream ? "holdStream" : "holdClean", true);
          if (!press.inStream) {
            setIsHoldingClean(true);
          }
        }, HOLD_MS)
      };

      pressRef.current = press;
      try {
        el?.setPointerCapture(e.pointerId);
      } catch {
        // Pointer capture may fail on some devices/simulators; ignore
      }
    }

    function finishPress(e: PointerEvent, cancelled: boolean) {
      const press = pressRef.current;
      if (!press || press.id !== e.pointerId) return;

      pressRef.current = null;
      clearTimeout(press.timer);
      setIsHoldingClean(false);

      const {
        onPauseChange: setPause,
        onOpenCaption: openCaption,
        onNavigate: navigate
      } = callbacksRef.current;

      if (press.engaged) {
        setPause(press.inStream ? "holdStream" : "holdClean", false);
        return;
      }

      if (cancelled) return;

      const rect = el?.getBoundingClientRect();
      const gesture = classifyGesture({
        elapsedMs: 0,
        inStream: press.inStream,
        onCaption: press.onCaption,
        clientX: e.clientX,
        stageLeft: rect?.left ?? 0,
        stageWidth: rect?.width ?? 0
      });

      if (gesture.type === "tap") {
        if (gesture.action === "navigate_prev") navigate(-1);
        else if (gesture.action === "navigate_next") navigate(1);
        else if (gesture.action === "open_caption") openCaption();
      }
    }

    function handlePointerUp(e: PointerEvent) {
      finishPress(e, false);
    }

    function handlePointerCancel(e: PointerEvent) {
      finishPress(e, true);
    }

    function handleContextMenu(e: MouseEvent) {
      e.preventDefault();
    }

    el.addEventListener("pointerdown", handlePointerDown);
    el.addEventListener("pointerup", handlePointerUp);
    el.addEventListener("pointercancel", handlePointerCancel);
    el.addEventListener("contextmenu", handleContextMenu);

    return () => {
      if (pressRef.current) {
        const activePress = pressRef.current;
        clearTimeout(activePress.timer);
        pressRef.current = null;
        if (activePress.engaged) {
          callbacksRef.current.onPauseChange(
            activePress.inStream ? "holdStream" : "holdClean",
            false
          );
        }
      }
      el.removeEventListener("pointerdown", handlePointerDown);
      el.removeEventListener("pointerup", handlePointerUp);
      el.removeEventListener("pointercancel", handlePointerCancel);
      el.removeEventListener("contextmenu", handleContextMenu);
    };
  }, [containerRef]);

  return {
    isHoldingClean
  };
}
