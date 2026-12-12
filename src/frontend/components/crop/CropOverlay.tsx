import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

import { Loader2, X, ZoomIn } from "lucide-react";

import "react-easy-crop/react-easy-crop.css";
import Cropper, { type Area, type Point } from "react-easy-crop";

import { AnimatedFlattenPill } from "@/frontend/components/crop/AnimatedFlattenPill";
import {
  aspectForMode,
  type AspectRatioMode,
  RATIO_OPTIONS
} from "@/frontend/components/crop/constants";
import { getCroppedFile } from "@/frontend/components/crop/crop-image";
import {
  getAnimatedCropStatus,
  shouldShowCropResetButton
} from "@/frontend/components/crop/crop-status";
import { CropResetButton } from "@/frontend/components/crop/CropResetButton";
import { Button } from "@/frontend/components/ui/button";
import { Slider } from "@/frontend/components/ui/slider";

type CropSource =
  | { kind: "file"; file: File }
  | { kind: "url"; url: string; name: string };

export type CropCommit = {
  mode: AspectRatioMode;
  zoom: number;
  croppedAreaPixels: Area;
  mediaSize: { width: number; height: number };
};

type BaseProps = {
  source: CropSource;
  position?: { index: number; total: number };
  isLast?: boolean;
  headerLabel?: string;
  applyLabel?: string;
  lockAspect?: number;
  cropShape?: "rect" | "round";
  isAnimated?: boolean;
  initialCrop?: { mode: AspectRatioMode; croppedAreaPixels: Area };
  onCancel: () => void;
};

type CropOverlayProps = BaseProps &
  (
    | {
        applyAs?: "file";
        onApply: (file: File) => void | Promise<void>;
      }
    | {
        applyAs: "crop";
        onApply: (commit: CropCommit) => void | Promise<void>;
      }
  );

export function CropOverlay(props: CropOverlayProps) {
  const {
    source,
    position,
    isLast = true,
    headerLabel,
    applyLabel,
    lockAspect,
    cropShape = "rect",
    isAnimated,
    initialCrop,
    onCancel
  } = props;

  const [imageUrl, setImageUrl] = useState<string>("");
  const [crop, setCrop] = useState<Point>({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [aspectMode, setAspectMode] = useState<AspectRatioMode>(
    initialCrop?.mode ?? "original"
  );
  const [loadedMediaSize, setLoadedMediaSize] = useState<{
    width: number;
    height: number;
  } | null>(null);
  const [croppedAreaPixels, setCroppedAreaPixels] = useState<Area | null>(
    initialCrop?.croppedAreaPixels ?? null
  );
  const [isProcessing, setIsProcessing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [seedVersion, setSeedVersion] = useState(0);

  useEffect(() => {
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = originalOverflow;
    };
  }, []);

  const sourceKind = source.kind;
  const sourceFile = sourceKind === "file" ? source.file : null;
  const sourceUrl = sourceKind === "url" ? source.url : null;
  const sourceName = sourceKind === "file" ? source.file.name : source.name;

  useEffect(() => {
    if (sourceKind === "file" && sourceFile) {
      const url = URL.createObjectURL(sourceFile);
      setImageUrl(url);
      return () => {
        URL.revokeObjectURL(url);
      };
    } else if (sourceUrl) {
      setImageUrl(sourceUrl);
    }
  }, [sourceKind, sourceFile, sourceUrl]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !isProcessing && !event.defaultPrevented) {
        onCancel();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onCancel, isProcessing]);

  let aspect = lockAspect ?? 1;
  if (lockAspect === undefined) {
    aspect = aspectForMode(aspectMode, loadedMediaSize);
  }

  const resolvedApplyLabel =
    applyLabel ?? (position ? (isLast ? "Done" : "Next") : "Done");

  const cropStatusInput = {
    mode: aspectMode,
    zoom,
    croppedAreaPixels,
    mediaSize: loadedMediaSize
  };
  const animatedStatus = getAnimatedCropStatus(isAnimated, cropStatusInput);
  const showCropReset =
    lockAspect === undefined &&
    shouldShowCropResetButton(cropStatusInput, animatedStatus);

  function handleResetCrop() {
    setAspectMode("original");
    setZoom(1);
    setCrop({ x: 0, y: 0 });
    setCroppedAreaPixels(
      loadedMediaSize
        ? {
            x: 0,
            y: 0,
            width: loadedMediaSize.width,
            height: loadedMediaSize.height
          }
        : null
    );
    setSeedVersion(v => v + 1);
  }

  async function handleApply() {
    if (!imageUrl || !croppedAreaPixels || !loadedMediaSize || isProcessing) {
      return;
    }
    setIsProcessing(true);
    setErrorMessage(null);
    try {
      if (props.applyAs === "crop") {
        await props.onApply({
          mode: aspectMode,
          zoom,
          croppedAreaPixels,
          mediaSize: loadedMediaSize
        });
      } else {
        const croppedFile = await getCroppedFile(
          imageUrl,
          croppedAreaPixels,
          sourceName
        );
        await props.onApply(croppedFile);
      }
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : props.applyAs === "crop"
            ? "Failed to apply crop"
            : "Failed to crop image";
      setErrorMessage(message);
    } finally {
      setIsProcessing(false);
    }
  }

  const content = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Crop image"
      className="fixed inset-0 z-100 flex flex-col bg-black text-white"
    >
      {/* Header */}
      <div className="flex shrink-0 items-center justify-between border-b border-white/10 px-4 py-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          onClick={onCancel}
          disabled={isProcessing}
          aria-label="Cancel crop"
          className="text-white hover:bg-white/10 hover:text-white"
        >
          <X className="size-5" />
        </Button>
        {position ? (
          <span className="text-sm font-medium text-white/80">
            {position.index} of {position.total}
          </span>
        ) : headerLabel ? (
          <span className="text-sm font-medium text-white/80">
            {headerLabel}
          </span>
        ) : null}
        <Button
          type="button"
          size="sm"
          onClick={handleApply}
          disabled={isProcessing || !croppedAreaPixels || !loadedMediaSize}
          className="bg-white font-medium text-black hover:bg-white/90"
        >
          {isProcessing ? (
            <>
              <Loader2 className="mr-1.5 size-4 animate-spin" />
              Processing…
            </>
          ) : (
            resolvedApplyLabel
          )}
        </Button>
      </div>

      {/* Cropper Viewport */}
      <div className="relative min-h-0 flex-1 w-full bg-neutral-950">
        {imageUrl && (
          <Cropper
            key={seedVersion}
            image={imageUrl}
            crop={crop}
            zoom={zoom}
            aspect={aspect}
            cropShape={cropShape}
            minZoom={1}
            maxZoom={3}
            restrictPosition={true}
            showGrid={cropShape !== "round"}
            initialCroppedAreaPixels={
              seedVersion === 0 ? initialCrop?.croppedAreaPixels : undefined
            }
            onCropChange={setCrop}
            onZoomChange={setZoom}
            onCropComplete={(_, areaPixels) => setCroppedAreaPixels(areaPixels)}
            onMediaLoaded={mediaSize => {
              setLoadedMediaSize({
                width: mediaSize.naturalWidth,
                height: mediaSize.naturalHeight
              });
            }}
          />
        )}
        {loadedMediaSize && (animatedStatus !== "none" || showCropReset) && (
          <div className="absolute top-2.5 right-2.5 z-10 flex flex-col items-end gap-1.5">
            {animatedStatus !== "none" && (
              <AnimatedFlattenPill
                status={animatedStatus}
                onRestore={handleResetCrop}
              />
            )}
            {showCropReset && (
              <CropResetButton
                onReset={handleResetCrop}
                disabled={isProcessing}
              />
            )}
          </div>
        )}
      </div>

      {/* Bottom Controls */}
      <div className="flex shrink-0 flex-col gap-3 border-t border-white/10 bg-black/95 p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        {errorMessage && (
          <div className="mx-auto w-full max-w-md rounded-md border border-destructive/30 bg-destructive/10 px-3 py-1.5 text-center text-sm text-destructive">
            {errorMessage}
          </div>
        )}

        {/* Zoom Slider */}
        <div className="mx-auto flex w-full max-w-xs items-center gap-3">
          <ZoomIn className="size-4 shrink-0 text-white/60" />
          <Slider
            value={[zoom]}
            min={1}
            max={3}
            step={0.05}
            onValueChange={vals => setZoom(vals[0] ?? 1)}
            disabled={isProcessing}
            aria-label="Zoom"
            className="**:data-[slot=slider-range]:bg-white **:data-[slot=slider-thumb]:border-neutral-300 **:data-[slot=slider-thumb]:bg-white **:data-[slot=slider-track]:bg-neutral-800"
          />
        </div>

        {/* Aspect Ratio Chips */}
        {lockAspect === undefined && (
          <div className="flex items-center justify-center gap-2">
            {RATIO_OPTIONS.map(option => {
              const isSelected = aspectMode === option.mode;
              return (
                <Button
                  key={option.mode}
                  type="button"
                  size="sm"
                  variant={isSelected ? "secondary" : "ghost"}
                  disabled={isProcessing}
                  onClick={() => {
                    setAspectMode(option.mode);
                    setCrop({ x: 0, y: 0 });
                  }}
                  className={
                    isSelected
                      ? "bg-white font-medium text-black hover:bg-white/90"
                      : "text-white/70 hover:bg-white/10 hover:text-white"
                  }
                >
                  {option.label}
                </Button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );

  if (typeof document === "undefined") {
    return content;
  }

  return createPortal(content, document.body);
}
