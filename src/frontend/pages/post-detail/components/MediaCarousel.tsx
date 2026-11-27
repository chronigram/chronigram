import { useRef, useState } from "react";

import { cn } from "cn";
import { ChevronLeft, ChevronRight } from "lucide-react";

import type { MediaView } from "@/backend/modules/media/model";
import { letterboxTreatment } from "@/frontend/components/media/letterbox";
import { MediaVideo } from "@/frontend/components/media/MediaVideo";
import { Button } from "@/frontend/components/ui/button";
import { mediaAspectRatio, mediaUrl } from "@/frontend/lib/media";
import type { LetterboxStyle } from "@/shared/media";

export function MediaCarousel({
  media,
  letterbox
}: {
  media: MediaView[];
  letterbox?: LetterboxStyle;
}) {
  const [active, setActive] = useState(0);
  const trackRef = useRef<HTMLDivElement>(null);
  const treatment = letterboxTreatment(letterbox);
  const activeItem = media[active];
  const frameRatio = activeItem ? mediaAspectRatio(activeItem) : "1 / 1";

  const goTo = (index: number) => {
    const track = trackRef.current;
    if (!track) return;
    track.scrollTo({ left: index * track.clientWidth, behavior: "smooth" });
  };

  const buttonClassName =
    "absolute top-1/2 hidden -translate-y-1/2 rounded-full bg-black/20 text-white opacity-0 transition hover:bg-black/35 focus-visible:opacity-100 group-hover:opacity-100 md:flex";

  return (
    <div className="relative w-full md:h-full">
      <div
        className="group relative w-full max-h-[75vh] overflow-hidden md:h-full md:max-h-none"
        style={{ aspectRatio: frameRatio }}
      >
        <div
          ref={trackRef}
          onScroll={event => {
            const track = event.currentTarget;
            setActive(
              Math.round(track.scrollLeft / Math.max(1, track.clientWidth))
            );
          }}
          className="absolute inset-0 flex snap-x snap-mandatory overflow-x-auto overflow-y-hidden scrollbar-none [&::-webkit-scrollbar]:hidden"
        >
          {media.map((item, index) => (
            <div
              key={item.id}
              className={cn(
                "relative flex h-full w-full shrink-0 snap-center snap-always items-center justify-center overflow-hidden",
                treatment.frameClassName
              )}
            >
              {treatment.placeholder === "cover" && item.placeholder && (
                <div
                  aria-hidden="true"
                  className="absolute inset-0 bg-cover bg-center"
                  style={{ backgroundImage: `url(${item.placeholder})` }}
                />
              )}
              {item.kind === "video" ? (
                <MediaVideo
                  media={item}
                  isActive={index === active}
                  fit="contain"
                />
              ) : (
                <img
                  src={mediaUrl(item.variants?.small ?? item.path)}
                  alt={`Post photo ${index + 1} of ${media.length}`}
                  loading={index === 0 ? "eager" : "lazy"}
                  className="relative size-full object-contain"
                />
              )}
            </div>
          ))}
        </div>
        {media.length > 1 && (
          <>
            {active > 0 && (
              <Button
                type="button"
                variant="secondary"
                size="icon-sm"
                aria-label="Previous photo"
                onClick={() => goTo(active - 1)}
                className={cn(buttonClassName, "left-2")}
              >
                <ChevronLeft aria-hidden="true" className="size-4" />
              </Button>
            )}
            {active < media.length - 1 && (
              <Button
                type="button"
                variant="secondary"
                size="icon-sm"
                aria-label="Next photo"
                onClick={() => goTo(active + 1)}
                className={cn(buttonClassName, "right-2")}
              >
                <ChevronRight aria-hidden="true" className="size-4" />
              </Button>
            )}
            <div
              aria-hidden="true"
              className="absolute bottom-2 left-1/2 flex -translate-x-1/2 gap-1.5"
            >
              {media.map((item, index) => (
                <span
                  key={item.id}
                  className={cn(
                    "size-1.5 rounded-full",
                    index === active ? "bg-white" : "bg-white/40"
                  )}
                />
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
