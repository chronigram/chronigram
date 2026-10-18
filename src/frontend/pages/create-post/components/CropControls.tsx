import { ZoomIn } from "lucide-react";

import {
  type AspectRatioMode,
  RATIO_OPTIONS
} from "@/frontend/components/crop/constants";
import {
  SegmentedControl,
  SegmentedControlItem
} from "@/frontend/components/segmented-control/SegmentedControl";
import { Slider } from "@/frontend/components/ui/slider";

type CropControlsProps = {
  mode: AspectRatioMode;
  zoom: number;
  onAspectChange: (mode: AspectRatioMode) => void;
  onZoomChange: (zoom: number) => void;
};

export function CropControls({
  mode,
  zoom,
  onAspectChange,
  onZoomChange
}: CropControlsProps) {
  return (
    <div
      onPointerDown={e => e.stopPropagation()}
      onClick={e => e.stopPropagation()}
      className="pointer-events-none absolute inset-x-2.5 bottom-2.5 z-10 flex items-center justify-between gap-2"
    >
      <SegmentedControl
        variant="dark"
        className="pointer-events-auto"
        value={mode}
        onValueChange={next => onAspectChange(next as AspectRatioMode)}
        aria-label="Crop aspect ratio"
      >
        {RATIO_OPTIONS.map(option => (
          <SegmentedControlItem key={option.mode} value={option.mode}>
            {option.label}
          </SegmentedControlItem>
        ))}
      </SegmentedControl>

      <div className="pointer-events-auto inline-flex items-center gap-2 rounded-full border border-white/10 bg-black/60 px-3 py-1.5 text-neutral-400 shadow-xs backdrop-blur-md">
        <ZoomIn className="size-3.5 shrink-0 text-neutral-400" />
        <Slider
          value={[zoom]}
          min={1}
          max={3}
          step={0.05}
          onValueChange={vals => onZoomChange(vals[0] ?? 1)}
          aria-label="Zoom"
          className="w-20 sm:w-28 **:data-[slot=slider-range]:bg-white **:data-[slot=slider-thumb]:border-neutral-300 **:data-[slot=slider-thumb]:bg-white **:data-[slot=slider-track]:bg-neutral-800"
        />
      </div>
    </div>
  );
}
