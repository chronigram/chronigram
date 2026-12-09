import { useState, type ReactNode } from "react";

import { cn } from "cn";
import { RotateCcw, Sparkles, TriangleAlert } from "lucide-react";

import {
  Popover,
  PopoverContent,
  PopoverTrigger
} from "@/frontend/components/ui/popover";
import { MAX_IMAGE_MEGAPIXELS } from "@/shared/media";

import type { AnimatedCropStatus } from "./crop-status";

type AnimatedFlattenPillProps = {
  status: Exclude<AnimatedCropStatus, "none">;
  onRestore?: () => void;
  className?: string;
};

const pillBase =
  "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs shadow-xs";

const popoverContentClassName = "w-72 p-3! text-sm z-[110]";

function PillShell({
  className,
  children
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      onPointerDown={e => e.stopPropagation()}
      onClick={e => e.stopPropagation()}
      onWheel={e => e.stopPropagation()}
      className={className}
    >
      {children}
    </div>
  );
}

export function AnimatedFlattenPill({
  status,
  onRestore,
  className
}: AnimatedFlattenPillProps) {
  const [open, setOpen] = useState(false);

  if (status === "preserved") {
    return (
      <PillShell className={className}>
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <button
              type="button"
              className={cn(
                pillBase,
                "cursor-pointer border border-white/10 bg-black/60 text-white backdrop-blur-md transition-colors hover:bg-black/80"
              )}
            >
              <Sparkles className="size-3.5" aria-hidden="true" />
              <span>Animated</span>
            </button>
          </PopoverTrigger>
          <PopoverContent
            align="end"
            sideOffset={8}
            className={popoverContentClassName}
          >
            <p className="font-medium">Animation preserved</p>
            <p className="mt-1 text-muted-foreground">
              This image will be posted as an animated image. Changing the
              aspect ratio, zooming, or cropping will flatten it into a single
              still frame.
            </p>
          </PopoverContent>
        </Popover>
      </PillShell>
    );
  }

  if (status === "flattened-oversized") {
    return (
      <PillShell className={className}>
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <button
              type="button"
              className={cn(
                pillBase,
                "cursor-pointer border border-amber-400/40 bg-amber-950/80 text-amber-100 backdrop-blur-md"
              )}
            >
              <TriangleAlert className="size-3.5" aria-hidden="true" />
              <span>Still image</span>
            </button>
          </PopoverTrigger>
          <PopoverContent
            align="end"
            sideOffset={8}
            className={popoverContentClassName}
          >
            <p className="font-medium">Animation will not be kept</p>
            <p className="mt-1 text-muted-foreground">
              This image is larger than the {MAX_IMAGE_MEGAPIXELS} megapixel
              limit. It will be resized to a still image on upload.
            </p>
          </PopoverContent>
        </Popover>
      </PillShell>
    );
  }

  return (
    <PillShell className={className}>
      <div className="inline-flex items-stretch overflow-hidden rounded-full border border-amber-400/40 bg-amber-950/80 text-amber-100 shadow-xs backdrop-blur-md">
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <button
              type="button"
              className="inline-flex cursor-pointer items-center gap-1.5 px-3 py-1 text-xs"
            >
              <TriangleAlert className="size-3.5" aria-hidden="true" />
              <span>Still image</span>
            </button>
          </PopoverTrigger>
          <PopoverContent
            align="end"
            sideOffset={8}
            className={popoverContentClassName}
          >
            <p className="font-medium">Animation will be lost</p>
            <p className="mt-1 text-muted-foreground">
              Your current crop will flatten this animation into a single still
              frame on upload. Restore the original image to keep the animation.
            </p>
            <button
              type="button"
              onClick={() => {
                onRestore?.();
                setOpen(false);
              }}
              className="mt-3 inline-flex cursor-pointer items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90"
            >
              <RotateCcw className="size-3.5" aria-hidden="true" />
              <span>Restore animation</span>
            </button>
          </PopoverContent>
        </Popover>
        <button
          type="button"
          aria-label="Restore animation"
          onClick={() => {
            onRestore?.();
            setOpen(false);
          }}
          className="inline-flex cursor-pointer items-center gap-1.5 border-l border-amber-400/30 px-3 py-1 text-xs"
        >
          <RotateCcw className="size-3.5" aria-hidden="true" />
          <span>Restore</span>
        </button>
      </div>
    </PillShell>
  );
}
