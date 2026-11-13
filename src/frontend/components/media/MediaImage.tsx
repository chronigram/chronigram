import { useState } from "react";

import { cn } from "cn";
import { Play } from "lucide-react";

import { mediaUrl } from "@/frontend/lib/media";
import { MEDIA_VARIANTS, MEDIA_VARIANT_EDGES } from "@/shared/media";

import { variantWidthPx } from "./dimensions";
import { letterboxTreatment, type LetterboxTreatment } from "./letterbox";
import type { MediaImageProps } from "./types";

const COVER_TREATMENT: LetterboxTreatment = { placeholder: "cover" };

export function MediaImage({
  media,
  variant = "small",
  alt,
  sizes,
  className,
  fit = "cover",
  letterbox
}: MediaImageProps) {
  const [loaded, setLoaded] = useState(false);
  const treatment =
    fit === "contain" ? letterboxTreatment(letterbox) : COVER_TREATMENT;
  const isAnimated = Boolean(media.animated);
  const isVideo = media.kind === "video";

  if (isVideo && !media.variants?.[variant]) {
    return (
      <div
        role="img"
        aria-label={alt}
        className={cn(
          "relative flex h-full w-full items-center justify-center bg-zinc-900 text-zinc-500",
          className
        )}
      >
        <Play
          className="size-8 md:size-12 fill-current text-white/50"
          aria-hidden="true"
        />
      </div>
    );
  }

  const src = isAnimated
    ? media.path
    : (media.variants?.[variant] ?? media.path);

  const candidates =
    !isAnimated && media.variants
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
      {media.placeholder && treatment.placeholder !== "none" && (
        <div
          aria-hidden="true"
          className={cn(
            "absolute inset-0 bg-center",
            treatment.placeholder === "contain" ? "bg-contain" : "bg-cover"
          )}
          style={{ backgroundImage: `url(${media.placeholder})` }}
        />
      )}
      <img
        src={mediaUrl(src)}
        srcSet={srcSet}
        sizes={sizes}
        alt={alt}
        width={media.width ?? undefined}
        height={media.height ?? undefined}
        loading="lazy"
        decoding="async"
        ref={el => {
          if (el?.complete) setLoaded(true);
        }}
        onLoad={() => setLoaded(true)}
        className={cn(
          "relative h-full w-full transition-opacity duration-300",
          fit === "contain" ? "object-contain" : "object-cover",
          loaded ? "opacity-100" : "opacity-0",
          className
        )}
      />
    </>
  );
}
