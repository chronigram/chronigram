import { useState } from "react";

import { cn } from "cn";
import { ImagePlus, Loader2, Play, X } from "lucide-react";

import { getAnimatedCropStatus } from "@/frontend/components/crop/crop-status";
import {
  isVideoItem,
  type SelectedImage
} from "@/frontend/pages/create-post/hooks/useCreatePostDraft";
import { formatDuration } from "@/shared/media";
import { MAX_MEDIA_PER_POST } from "@/shared/posts";

type PhotoStripProps = {
  images: SelectedImage[];
  selectedIndex: number;
  onSelect: (index: number) => void;
  onRemove: (id: string) => void;
  onAdd: () => void;
};

export function PhotoStrip({
  images,
  selectedIndex,
  onSelect,
  onRemove,
  onAdd
}: PhotoStripProps) {
  return (
    <div className="grid grid-cols-4 gap-3">
      {images.map((image, index) => {
        const isSelected = index === selectedIndex;
        const isVideo = isVideoItem(image);
        return (
          <PhotoStripItem
            key={image.id}
            image={image}
            index={index}
            isSelected={isSelected}
            isVideo={isVideo}
            onSelect={onSelect}
            onRemove={onRemove}
          />
        );
      })}

      {images.length < MAX_MEDIA_PER_POST && (
        <div className="group aspect-square overflow-hidden rounded-lg shadow-xs transition-shadow hover:shadow-sm has-focus-visible:ring-2 has-focus-visible:ring-ring has-focus-visible:ring-offset-2 has-focus-visible:ring-offset-card">
          <button
            type="button"
            onClick={onAdd}
            aria-label="Add media"
            className="flex size-full cursor-pointer flex-col items-center justify-center gap-1.5 bg-secondary p-2 text-center transition-colors hover:bg-secondary/80 focus-visible:outline-hidden"
          >
            <span className="flex size-8 items-center justify-center rounded-full bg-accent text-primary transition-transform group-hover:scale-105">
              <ImagePlus className="size-5" />
            </span>
            <span className="hidden min-[440px]:block text-[11px] font-semibold leading-tight">
              Add media
            </span>
          </button>
        </div>
      )}
    </div>
  );
}

function PhotoStripItem({
  image,
  index,
  isSelected,
  isVideo,
  onSelect,
  onRemove
}: {
  image: SelectedImage;
  index: number;
  isSelected: boolean;
  isVideo: boolean;
  onSelect: (index: number) => void;
  onRemove: (id: string) => void;
}) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const posterSrc = image.posterUrl || image.previewUrl;
  const showPlaceholder = !posterSrc || failedSrc === posterSrc;
  const animatedStatus = getAnimatedCropStatus(image.animated, image.crop);

  return (
    <div
      className={cn(
        "group relative aspect-square overflow-hidden rounded-lg shadow-xs transition-shadow hover:shadow-sm",
        isSelected && "ring-2 ring-primary ring-offset-2 ring-offset-card"
      )}
    >
      <button
        type="button"
        onClick={() => onSelect(index)}
        aria-label={`Preview ${image.originalFile.name}`}
        aria-current={isSelected ? "true" : undefined}
        className="size-full cursor-pointer focus-visible:outline-hidden"
      >
        {isVideo ? (
          showPlaceholder ? (
            <div className="grid size-full place-items-center bg-zinc-800 text-zinc-400">
              <Play className="size-5 fill-current text-white/70" />
            </div>
          ) : (
            <>
              <img
                src={posterSrc}
                alt=""
                onError={() => setFailedSrc(posterSrc)}
                className="size-full object-cover"
              />
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/20">
                <Play className="size-4 fill-white text-white drop-shadow-xs" />
              </div>
            </>
          )
        ) : !image.previewUrl || image.probing ? (
          <div className="grid size-full place-items-center bg-zinc-800 text-zinc-300">
            <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          </div>
        ) : (
          <img
            src={image.previewUrl}
            alt=""
            className="size-full object-cover"
          />
        )}
      </button>

      {index === 0 && (
        <span className="pointer-events-none absolute bottom-1.5 left-1.5 rounded-[4px] bg-primary px-1.5 py-0.5 text-[10px] font-medium tracking-wider text-primary-foreground uppercase shadow-xs">
          Cover
        </span>
      )}

      {isVideo && image.duration !== undefined && (
        <span
          className={cn(
            "pointer-events-none absolute bottom-1.5 right-1.5 rounded bg-black/70 px-1 py-0.5 text-[9px] font-medium text-white shadow-xs backdrop-blur-xs",
            index === 0 && "hidden min-[440px]:inline"
          )}
        >
          {formatDuration(image.duration)}
        </span>
      )}

      {!isVideo && !image.probing && animatedStatus !== "none" && (
        <span
          className={cn(
            "pointer-events-none absolute bottom-1.5 right-1.5 rounded px-1 py-0.5 text-[9px] font-medium shadow-xs backdrop-blur-xs",
            animatedStatus === "preserved"
              ? "bg-black/70 text-white"
              : "bg-amber-600/90 text-white",
            index === 0 && "hidden min-[440px]:inline"
          )}
        >
          {animatedStatus === "preserved" ? "GIF" : "Still"}
        </span>
      )}

      <button
        type="button"
        aria-label={`Remove ${image.originalFile.name}`}
        title="Remove"
        onClick={e => {
          e.stopPropagation();
          onRemove(image.id);
        }}
        className="absolute top-1.5 right-1.5 flex size-6 cursor-pointer items-center justify-center rounded-full bg-black/70 text-white transition-all pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100 pointer-fine:focus-visible:opacity-100 hover:bg-destructive active:bg-destructive pointer-coarse:after:absolute pointer-coarse:after:-inset-1.5 pointer-coarse:after:content-['']"
      >
        <X className="size-3" aria-hidden="true" />
      </button>
    </div>
  );
}
