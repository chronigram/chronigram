import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

import { Loader2, X, ZoomIn } from "lucide-react";

import "react-easy-crop/react-easy-crop.css";
import Cropper, { type Area, type Point } from "react-easy-crop";

import { getCroppedFile } from "@/frontend/components/crop/crop-image";
import { Button } from "@/frontend/components/ui/button";
import { Slider } from "@/frontend/components/ui/slider";

type CropSource =
  | { kind: "file"; file: File }
  | { kind: "url"; url: string; name: string };

type CropOverlayProps = {
  source: CropSource;
  position?: { index: number; total: number };
  isLast?: boolean;
  headerLabel?: string;
  applyLabel?: string;
  lockAspect?: number;
  onApply: (file: File) => void | Promise<void>;
  onCancel: () => void;
};

type AspectRatioMode = "original" | "1:1" | "4:5" | "16:9";

const RATIO_OPTIONS: { label: string; mode: AspectRatioMode }[] = [
  { label: "Original", mode: "original" },
  { label: "1:1", mode: "1:1" },
  { label: "4:5", mode: "4:5" },
  { label: "16:9", mode: "16:9" }
];

export function CropOverlay({
  source,
  position,
  isLast = true,
  headerLabel,
  applyLabel,
  lockAspect,
  onApply,
  onCancel
}: CropOverlayProps) {
  const [imageUrl, setImageUrl] = useState<string>("");
  const [crop, setCrop] = useState<Point>({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [aspectMode, setAspectMode] = useState<AspectRatioMode>("original");
  const [loadedMediaSize, setLoadedMediaSize] = useState<{
    width: number;
    height: number;
  } | null>(null);
  const [croppedAreaPixels, setCroppedAreaPixels] = useState<Area | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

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
      if (event.key === "Escape" && !isProcessing) {
        onCancel();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onCancel, isProcessing]);

  let aspect = lockAspect ?? 1;
  if (lockAspect === undefined) {
    if (aspectMode === "original") {
      aspect = loadedMediaSize
        ? loadedMediaSize.width / loadedMediaSize.height
        : 1;
    } else if (aspectMode === "1:1") {
      aspect = 1;
    } else if (aspectMode === "4:5") {
      aspect = 4 / 5;
    } else if (aspectMode === "16:9") {
      aspect = 16 / 9;
    }
  }

  const resolvedApplyLabel =
    applyLabel ?? (position ? (isLast ? "Done" : "Next") : "Done");

  async function handleApply() {
    if (!imageUrl || !croppedAreaPixels || isProcessing) {
      return;
    }
    setIsProcessing(true);
    setErrorMessage(null);
    try {
      const croppedFile = await getCroppedFile(
        imageUrl,
        croppedAreaPixels,
        sourceName
      );
      await onApply(croppedFile);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Failed to crop image";
      setErrorMessage(message);
      setIsProcessing(false);
    }
  }

  const content = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Crop image"
      className="fixed inset-0 z-[100] flex flex-col bg-black text-white"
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
          disabled={isProcessing || !croppedAreaPixels}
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
            image={imageUrl}
            crop={crop}
            zoom={zoom}
            aspect={aspect}
            minZoom={1}
            maxZoom={3}
            restrictPosition={true}
            showGrid={true}
            onCropChange={setCrop}
            onZoomChange={setZoom}
            onCropComplete={(_, areaPixels) => setCroppedAreaPixels(areaPixels)}
            onMediaLoaded={mediaSize => {
              setLoadedMediaSize({
                width: mediaSize.width,
                height: mediaSize.height
              });
            }}
          />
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
            className="[&_[data-slot=slider-range]]:bg-white [&_[data-slot=slider-thumb]]:border-neutral-300 [&_[data-slot=slider-thumb]]:bg-white [&_[data-slot=slider-track]]:bg-neutral-800"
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
