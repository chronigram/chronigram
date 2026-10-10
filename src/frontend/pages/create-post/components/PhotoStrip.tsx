import { cn } from "cn";
import { ImagePlus, X } from "lucide-react";

import type { SelectedImage } from "@/frontend/pages/create-post/hooks/useCreatePostDraft";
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
        return (
          <div
            key={image.id}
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
              <img
                src={image.previewUrl}
                alt=""
                className="size-full object-cover"
              />
            </button>

            {index === 0 && (
              <span className="pointer-events-none absolute top-1.5 left-1.5 rounded-[4px] bg-primary px-1.5 py-0.5 text-[10px] font-medium tracking-wider text-primary-foreground uppercase shadow-xs">
                Cover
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
              className="absolute top-1.5 right-1.5 flex size-6 cursor-pointer items-center justify-center rounded-full bg-black/70 text-white opacity-0 transition-all hover:bg-destructive focus-visible:opacity-100 group-hover:opacity-100"
            >
              <X className="size-3" />
            </button>
          </div>
        );
      })}

      {images.length < MAX_MEDIA_PER_POST && (
        <button
          type="button"
          onClick={onAdd}
          aria-label="Add photos"
          className="group flex aspect-square cursor-pointer flex-col items-center justify-center gap-1.5 rounded-lg bg-secondary p-2 text-center transition-colors hover:bg-secondary/80"
        >
          <span className="flex size-8 items-center justify-center rounded-full bg-accent text-primary transition-transform group-hover:scale-105">
            <ImagePlus className="size-5" />
          </span>
          <span className="text-[11px] font-semibold leading-tight">
            Add photos
          </span>
        </button>
      )}
    </div>
  );
}
