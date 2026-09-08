import { useState } from "react";

import { Images } from "lucide-react";
import { Link } from "react-router";

import type { PostView } from "@/backend/modules/posts/model";
import { mediaUrl } from "@/frontend/lib/media";
import { cn } from "@/frontend/lib/utils";

export function GridImage({ post }: { post: PostView }) {
  const [loaded, setLoaded] = useState(false);
  const src = post.cover.variants?.thumb ?? post.cover.path;

  return (
    <Link
      to={`/p/${post.id}`}
      className="relative block aspect-square overflow-hidden rounded-lg bg-accent"
    >
      {post.cover.placeholder && (
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-cover bg-center"
          style={{ backgroundImage: `url(${post.cover.placeholder})` }}
        />
      )}
      <img
        src={mediaUrl(src)}
        alt={post.caption || "Post photo"}
        loading="lazy"
        onLoad={() => setLoaded(true)}
        className={cn(
          "relative h-full w-full object-cover transition-opacity duration-300",
          loaded ? "opacity-100" : "opacity-0"
        )}
      />
      {post.mediaCount > 1 && (
        <span className="absolute top-1.5 right-1.5 flex items-center gap-1 rounded-md bg-black/45 px-1.5 py-0.5 text-[0.65rem] font-medium text-white">
          <Images aria-hidden="true" className="size-3" />
          {post.mediaCount}
        </span>
      )}
    </Link>
  );
}
