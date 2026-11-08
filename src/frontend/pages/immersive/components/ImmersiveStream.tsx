import type { RefObject } from "react";

import { cn } from "cn";

type ImmersiveStreamProps = {
  maskRef: RefObject<HTMLDivElement | null>;
  trackRef: RefObject<HTMLDivElement | null>;
  isHoldingClean: boolean;
  hidden?: boolean;
};

const MASK_FADE =
  "linear-gradient(to bottom, transparent 0, #000 34%, #000 calc(100% - 12px), transparent 100%)";

export function ImmersiveStream({
  maskRef,
  trackRef,
  isHoldingClean,
  hidden = false
}: ImmersiveStreamProps) {
  const isHidden = isHoldingClean || hidden;
  return (
    <div
      className={cn(
        "stream absolute left-3 right-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] h-[40cqh] md:left-5 md:right-auto md:w-[400px] md:h-[46cqh] pointer-events-none z-10 transition-opacity duration-200",
        isHidden ? "opacity-0 pointer-events-none" : "opacity-100"
      )}
      aria-hidden="true"
    >
      <div
        ref={maskRef}
        style={{ WebkitMaskImage: MASK_FADE, maskImage: MASK_FADE }}
        className="absolute inset-0 overflow-hidden pointer-events-auto"
      >
        <div
          ref={trackRef}
          className="absolute left-0 right-0 bottom-3.5 flex flex-col gap-[7px] will-change-transform pointer-events-auto"
        />
      </div>
    </div>
  );
}
