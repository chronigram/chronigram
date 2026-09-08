import { useState } from "react";

import type { MediaView } from "@/backend/modules/media/model";
import { mediaUrl } from "@/frontend/lib/media";
import { cn } from "@/frontend/lib/utils";

export function MediaCarousel({ media }: { media: MediaView[] }) {
  const [active, setActive] = useState(0);

  return (
    <div className="relative w-full">
      <div
        onScroll={event => {
          const track = event.currentTarget;
          setActive(
            Math.round(track.scrollLeft / Math.max(1, track.clientWidth))
          );
        }}
        className="flex aspect-square w-full snap-x snap-mandatory overflow-x-auto md:max-h-full scrollbar-none [&::-webkit-scrollbar]:hidden"
      >
        {media.map((item, index) => (
          <div
            key={item.id}
            className="flex w-full shrink-0 snap-center snap-always items-center justify-center bg-accent"
          >
            <img
              src={mediaUrl(item.variants?.small ?? item.path)}
              alt={`Post photo ${index + 1} of ${media.length}`}
              loading={index === 0 ? "eager" : "lazy"}
              className="size-full object-contain"
            />
          </div>
        ))}
      </div>
      {media.length > 1 && (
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
      )}
    </div>
  );
}
