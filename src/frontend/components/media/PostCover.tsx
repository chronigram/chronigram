import { cn } from "cn";
import { Images, Play } from "lucide-react";
import { Link } from "react-router";

import { mediaAspectRatio } from "@/frontend/lib/media";
import { formatDuration } from "@/shared/media";

import { SIZES_BY_SHAPE } from "./constants";
import { letterboxTreatment } from "./letterbox";
import { MediaImage } from "./MediaImage";
import type { PostCoverProps } from "./types";

export function PostCover({
  post,
  shape,
  variant = "small",
  letterbox,
  className,
  ...props
}: PostCoverProps) {
  const cover = post.cover;
  const ratio = mediaAspectRatio(cover);
  const treatment =
    shape === "natural" ? letterboxTreatment(letterbox) : undefined;
  const isVideo = cover.kind === "video";
  const hasPoster = Boolean(cover.variants);
  const duration =
    cover.durationMs != null ? formatDuration(cover.durationMs / 1000) : null;

  return (
    <Link
      to={`/p/${post.id}`}
      className={cn(
        "relative block overflow-hidden",
        shape === "square"
          ? "aspect-square rounded-lg bg-accent"
          : cn("max-h-[75vh] w-full rounded-xl", treatment?.frameClassName),
        className
      )}
      style={shape === "natural" ? { aspectRatio: ratio } : undefined}
      {...props}
    >
      <MediaImage
        media={cover}
        variant={variant}
        alt={post.caption || (isVideo ? "Post video" : "Post photo")}
        sizes={SIZES_BY_SHAPE[shape]}
        fit={shape === "natural" ? "contain" : "cover"}
        letterbox={shape === "natural" ? letterbox : undefined}
        className={shape === "square" ? "[&_svg]:size-8" : "[&_svg]:size-12"}
      />

      {isVideo && hasPoster && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div
            className={cn(
              "flex items-center justify-center rounded-full bg-black/60 text-white shadow-md backdrop-blur-md",
              shape === "square" ? "size-9" : "size-12"
            )}
          >
            <Play
              className={cn(
                "fill-current translate-x-0.5",
                shape === "square" ? "size-4.5" : "size-6"
              )}
              aria-hidden="true"
            />
          </div>
        </div>
      )}

      {isVideo && duration && (
        <span
          className={cn(
            "pointer-events-none absolute flex items-center rounded-md bg-black/60 px-1.5 py-0.5 font-medium text-white shadow-xs backdrop-blur-md",
            shape === "square"
              ? "bottom-1.5 right-1.5 text-[0.65rem]"
              : "bottom-2 right-2 text-xs"
          )}
        >
          {duration}
        </span>
      )}

      {post.mediaCount > 1 && (
        <span
          className={cn(
            "absolute flex items-center gap-1 rounded-md bg-black/45 px-1.5 py-0.5 text-[0.65rem] font-medium text-white",
            shape === "square" ? "top-1.5 right-1.5" : "top-2 right-2"
          )}
        >
          <Images aria-hidden="true" className="size-3" />
          {post.mediaCount}
        </span>
      )}
    </Link>
  );
}
