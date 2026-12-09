import { useState, useRef } from "react";

import { Loader2, Play } from "lucide-react";
import Cropper, { type Area, type Point } from "react-easy-crop";

import "react-easy-crop/react-easy-crop.css";

import { AnimatedFlattenPill } from "@/frontend/components/crop/AnimatedFlattenPill";
import {
  aspectForMode,
  type AspectRatioMode
} from "@/frontend/components/crop/constants";
import {
  getAnimatedCropStatus,
  shouldShowCropResetButton
} from "@/frontend/components/crop/crop-status";
import { CropResetButton } from "@/frontend/components/crop/CropResetButton";
import { CropControls } from "@/frontend/pages/create-post/components/CropControls";
import { VideoPreviewDialog } from "@/frontend/pages/create-post/components/VideoPreviewDialog";
import {
  isVideoItem,
  type SelectedImage
} from "@/frontend/pages/create-post/hooks/useCreatePostDraft";
import { formatDuration } from "@/shared/media";

type CropFrameProps = {
  image: SelectedImage;
  index: number;
  total: number;
  hasInteracted: boolean;
  seedVersion: number;
  onCropChange: (crop: Point) => void;
  onZoomChange: (zoom: number) => void;
  onAspectChange: (mode: AspectRatioMode) => void;
  onCropComplete: (areaPixels: Area) => void;
  onMediaLoaded: (mediaSize: { width: number; height: number }) => void;
  markInteracted: () => void;
  resetSelectedCrop: () => void;
  openEditor: () => void;
};

export function CropFrame({
  image,
  index,
  total,
  hasInteracted,
  seedVersion,
  onCropChange,
  onZoomChange,
  onAspectChange,
  onCropComplete,
  onMediaLoaded,
  markInteracted,
  resetSelectedCrop,
  openEditor
}: CropFrameProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const isVideo = isVideoItem(image);
  const pointerStartRef = useRef<{ x: number; y: number } | null>(null);
  const isDraggingRef = useRef(false);

  if (isVideo) {
    const posterSrc = image.posterUrl || image.previewUrl;
    const showPlaceholder = !posterSrc || failedSrc === posterSrc;

    return (
      <>
        <div
          role="button"
          tabIndex={0}
          aria-label="Play video preview"
          onClick={() => setIsPreviewOpen(true)}
          onKeyDown={e => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              setIsPreviewOpen(true);
            }
          }}
          className="group relative flex aspect-square w-full cursor-pointer select-none items-center justify-center overflow-hidden rounded-2xl bg-black focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          {showPlaceholder ? (
            <div className="flex size-full flex-col items-center justify-center bg-zinc-900 text-zinc-500">
              <Play className="size-16 fill-current text-white/50" />
            </div>
          ) : (
            <>
              <img
                src={posterSrc}
                alt=""
                onError={() => setFailedSrc(posterSrc)}
                className="size-full object-contain"
              />
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="rounded-full bg-black/60 p-4 text-white shadow-md backdrop-blur-md">
                  <Play className="size-8 translate-x-0.5 fill-current" />
                </div>
              </div>
            </>
          )}

          <span className="pointer-events-none absolute top-2.5 left-2.5 z-10 inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-black/60 px-3 py-1 text-xs text-white shadow-xs backdrop-blur-md">
            {index + 1} of {total} {total === 1 ? "Video" : "Items"}
          </span>

          {image.duration !== undefined && (
            <span className="pointer-events-none absolute top-2.5 right-2.5 z-10 inline-flex items-center gap-1 rounded-full border border-white/10 bg-black/60 px-2.5 py-1 text-xs font-medium text-white shadow-xs backdrop-blur-md">
              {formatDuration(image.duration)}
            </span>
          )}

          <span className="pointer-events-none absolute bottom-4 left-2.5 z-10 max-w-[70%] truncate rounded-md border border-white/10 bg-black/60 px-2 py-1 text-xs text-white opacity-0 shadow-xs backdrop-blur-md transition-opacity group-hover:opacity-100">
            {image.originalFile.name}
          </span>
        </div>

        <VideoPreviewDialog
          open={isPreviewOpen}
          onOpenChange={setIsPreviewOpen}
          file={image.originalFile}
          poster={showPlaceholder ? undefined : posterSrc}
        />
      </>
    );
  }

  if (!image.previewUrl || image.probing) {
    return (
      <div
        role="status"
        aria-label="Preparing photo"
        className="relative flex aspect-square w-full select-none flex-col items-center justify-center gap-2 overflow-hidden rounded-2xl bg-black text-white/80"
      >
        <Loader2 className="size-7 animate-spin" aria-hidden="true" />
        <span className="text-xs font-medium">Preparing photo...</span>
        <span className="pointer-events-none absolute top-2.5 left-2.5 z-10 inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-black/60 px-3 py-1 text-xs text-white shadow-xs backdrop-blur-md">
          {index + 1} of {total} {total === 1 ? "Photo" : "Photos"}
        </span>
      </div>
    );
  }

  function handlePointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (e.button === 0 || e.pointerType === "touch") {
      pointerStartRef.current = { x: e.clientX, y: e.clientY };
      isDraggingRef.current = false;
    }
  }

  function handlePointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (!pointerStartRef.current || e.buttons === 0) {
      pointerStartRef.current = null;
      return;
    }
    const dist = Math.hypot(
      e.clientX - pointerStartRef.current.x,
      e.clientY - pointerStartRef.current.y
    );
    if (dist >= 6) {
      isDraggingRef.current = true;
      markInteracted();
    }
  }

  function handlePointerUp() {
    pointerStartRef.current = null;
  }

  function handlePointerCancel() {
    pointerStartRef.current = null;
    isDraggingRef.current = false;
  }

  function handlePointerLeave() {
    pointerStartRef.current = null;
  }

  function handleClick() {
    if (isDraggingRef.current) {
      isDraggingRef.current = false;
      return;
    }
    openEditor();
  }

  function handleWheel() {
    markInteracted();
  }

  const aspect = aspectForMode(image.crop.mode, image.crop.mediaSize);
  const animatedStatus = getAnimatedCropStatus(image.animated, image.crop);
  const showCropReset = shouldShowCropResetButton(image.crop, animatedStatus);

  return (
    <div
      role="region"
      aria-label="Image preview and crop editor"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
      onPointerLeave={handlePointerLeave}
      onClick={handleClick}
      onWheel={handleWheel}
      className="group relative aspect-square w-full select-none overflow-hidden rounded-2xl bg-black cursor-grab active:cursor-grabbing [&_.reactEasyCrop_Container]:cursor-grab [&_.reactEasyCrop_Container:active]:cursor-grabbing"
    >
      <Cropper
        key={`${image.id}:${seedVersion}`}
        image={image.previewUrl}
        crop={image.crop.crop}
        zoom={image.crop.zoom}
        aspect={aspect}
        minZoom={1}
        maxZoom={3}
        restrictPosition={true}
        showGrid={true}
        initialCroppedAreaPixels={image.crop.croppedAreaPixels ?? undefined}
        onCropChange={onCropChange}
        onZoomChange={onZoomChange}
        onCropComplete={(_, areaPixels) => onCropComplete(areaPixels)}
        onMediaLoaded={mediaSize => {
          onMediaLoaded({
            width: mediaSize.naturalWidth,
            height: mediaSize.naturalHeight
          });
        }}
      />

      <span className="pointer-events-none absolute top-2.5 left-2.5 inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-black/60 px-3 py-1 text-xs text-white shadow-xs backdrop-blur-md z-10">
        {index + 1} of {total} {total === 1 ? "Photo" : "Photos"}
      </span>

      {(animatedStatus !== "none" || showCropReset) && (
        <div className="absolute top-2.5 right-2.5 z-10 flex flex-col items-end gap-1.5">
          {animatedStatus !== "none" && (
            <AnimatedFlattenPill
              status={animatedStatus}
              onRestore={resetSelectedCrop}
            />
          )}
          {showCropReset && <CropResetButton onReset={resetSelectedCrop} />}
        </div>
      )}

      <span className="pointer-events-none absolute bottom-14 left-2.5 max-w-[70%] truncate rounded-md border border-white/10 bg-black/60 px-2 py-1 text-xs text-white shadow-xs backdrop-blur-md opacity-0 transition-opacity group-hover:opacity-100 z-10">
        {image.originalFile.name}
      </span>

      {index === 0 && !hasInteracted && (
        <span className="pointer-events-none absolute bottom-14 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full border border-white/10 bg-black/60 px-2.5 py-1 text-xs text-white shadow-xs backdrop-blur-md transition-opacity z-10">
          Drag to reposition · Scroll to zoom
        </span>
      )}

      <CropControls
        mode={image.crop.mode}
        zoom={image.crop.zoom}
        onAspectChange={onAspectChange}
        onZoomChange={onZoomChange}
      />
    </div>
  );
}
