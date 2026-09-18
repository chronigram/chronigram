import { Images } from "lucide-react";
import { Link } from "react-router";

import { cn } from "@/frontend/lib/utils";

import { SIZES_BY_SHAPE } from "./constants";
import { MediaImage } from "./MediaImage";
import type { PostCoverProps } from "./types";

export function PostCover({
  post,
  shape,
  variant = "small",
  className,
  ...props
}: PostCoverProps) {
  const cover = post.cover;
  const ratio =
    cover.width && cover.height ? `${cover.width} / ${cover.height}` : "1 / 1";

  return (
    <Link
      to={`/p/${post.id}`}
      className={cn(
        "relative block overflow-hidden bg-accent",
        shape === "square"
          ? "aspect-square rounded-lg"
          : "max-h-[75vh] w-full rounded-xl",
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
