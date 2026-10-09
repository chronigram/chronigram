import { cn } from "cn";
import { Images } from "lucide-react";
import { Link } from "react-router";

import { mediaAspectRatio } from "@/frontend/lib/media";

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
        alt={post.caption || "Post photo"}
        sizes={SIZES_BY_SHAPE[shape]}
        fit={shape === "natural" ? "contain" : "cover"}
        letterbox={shape === "natural" ? letterbox : undefined}
      />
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
