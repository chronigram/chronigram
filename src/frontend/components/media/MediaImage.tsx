import { useState } from "react";

import { mediaUrl } from "@/frontend/lib/media";
import { cn } from "@/frontend/lib/utils";
import { MEDIA_VARIANTS, MEDIA_VARIANT_EDGES } from "@/shared/media";

import { variantWidthPx } from "./dimensions";
import type { MediaImageProps } from "./types";

export function MediaImage({
  media,
  variant = "small",
  alt,
  sizes,
  className
}: MediaImageProps) {
  const [loaded, setLoaded] = useState(false);
  const src = media.variants?.[variant] ?? media.path;
  const candidates = media.variants
    ? MEDIA_VARIANTS.flatMap(name => {
        const path = media.variants?.[name];
        if (!path) return [];
        const width = variantWidthPx(media, MEDIA_VARIANT_EDGES[name]);
        return width === null ? [] : [`${mediaUrl(path)} ${width}w`];
      })
    : [];
  const srcSet = candidates.length > 0 ? candidates.join(", ") : undefined;

  return (
    <>
      {media.placeholder && (
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-cover bg-center"
          style={{ backgroundImage: `url(${media.placeholder})` }}
        />
      )}
      <img
        src={mediaUrl(src)}
        srcSet={srcSet}
        sizes={sizes}
        alt={alt}
        loading="lazy"
        decoding="async"
        ref={el => {
          if (el?.complete) setLoaded(true);
        }}
        onLoad={() => setLoaded(true)}
        className={cn(
          "relative h-full w-full object-cover transition-opacity duration-300",
          loaded ? "opacity-100" : "opacity-0",
          className
        )}
      />
    </>
  );
}
