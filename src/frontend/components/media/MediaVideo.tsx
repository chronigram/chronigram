import { useEffect, useRef, useState } from "react";

import { cn } from "cn";
import { Play, Volume2, VolumeX } from "lucide-react";

import type { MediaView } from "@/backend/modules/media/model";
import { mediaUrl } from "@/frontend/lib/media";

type MediaVideoProps = {
  media: MediaView;
  isActive?: boolean;
  className?: string;
  videoClassName?: string;
  fit?: "cover" | "contain";
  controls?: boolean;
  playsInline?: boolean;
  preload?: "none" | "metadata" | "auto";
  unmutePosition?: "top-right" | "bottom-right";
};

export function MediaVideo({
  media,
  isActive,
  className,
  videoClassName,
  fit = "contain",
  controls = true,
  playsInline = true,
  preload = "metadata",
  unmutePosition = "top-right"
}: MediaVideoProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [hasMetadata, setHasMetadata] = useState(false);
  const [hasStarted, setHasStarted] = useState(false);
  const [hasError, setHasError] = useState(false);
  const [isMuted, setIsMuted] = useState(true);

  const posterSrc = media.variants?.small
    ? mediaUrl(media.variants.small)
    : undefined;
  const videoSrc = mediaUrl(media.path);

  // Synchronize autoplay and pausing based on slide active state
  useEffect(() => {
    const video = videoRef.current;
    if (!video || isActive === undefined) return;

    if (isActive) {
      video.muted = true;
      setIsMuted(true);
      video.play().catch(() => {
        // Autoplay may be blocked by browser policy without user gesture
      });
    } else {
      video.pause();
      video.muted = true;
      setIsMuted(true);
    }
  }, [isActive]);

  // Clean up on unmount: ensure video stops playing
  useEffect(() => {
    const video = videoRef.current;
    return () => {
      video?.pause();
    };
  }, []);

  const handleToggleMute = (e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    const video = videoRef.current;
    if (!video) return;

    const nextMuted = !video.muted;
    video.muted = nextMuted;
    setIsMuted(nextMuted);
  };

  const handleVolumeChange = () => {
    if (videoRef.current) {
      setIsMuted(videoRef.current.muted);
    }
  };

  const handlePlay = () => {
    setHasStarted(true);
  };

  return (
    <div
      className={cn(
        "relative flex size-full items-center justify-center overflow-hidden bg-black",
        className
      )}
    >
      <video
        ref={el => {
          videoRef.current = el;
          if (el && el.readyState >= 1) {
            setHasMetadata(true);
          }
        }}
        src={videoSrc}
        poster={posterSrc}
        controls={controls}
        playsInline={playsInline}
        preload={preload}
        onLoadedMetadata={() => setHasMetadata(true)}
        onError={() => setHasError(true)}
        onPlay={handlePlay}
        onPlaying={handlePlay}
        onVolumeChange={handleVolumeChange}
        width={media.width ?? undefined}
        height={media.height ?? undefined}
        className={cn(
          "size-full transition-opacity duration-200",
          hasMetadata ? "opacity-100" : "opacity-0",
          fit === "contain" ? "object-contain" : "object-cover",
          videoClassName
        )}
      />

      {posterSrc && !hasMetadata && !hasError && (
        <img
          src={posterSrc}
          alt=""
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute inset-0 size-full",
            fit === "cover" ? "object-cover" : "object-contain"
          )}
        />
      )}

      {!posterSrc && !hasStarted && !hasError && (
        <div
          role="button"
          tabIndex={0}
          aria-label="Play video"
          className="absolute inset-0 flex cursor-pointer items-center justify-center bg-zinc-900 text-zinc-500"
          onClick={() => {
            videoRef.current?.play().catch(() => {});
          }}
          onKeyDown={e => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              videoRef.current?.play().catch(() => {});
            }
          }}
        >
          <div className="rounded-full bg-black/60 p-4 text-white shadow-md backdrop-blur-md">
            <Play
              className="size-8 fill-current translate-x-0.5"
              aria-hidden="true"
            />
          </div>
        </div>
      )}

      {hasError && (
        <div
          role="alert"
          className="absolute inset-0 flex flex-col items-center justify-center bg-black/85 p-4 text-center text-sm font-medium text-white select-none pointer-events-auto"
        >
          <p>{"This device can't play this video."}</p>
        </div>
      )}

      {isActive && !hasError && (
        <button
          type="button"
          onClick={handleToggleMute}
          aria-label={isMuted ? "Unmute video" : "Mute video"}
          className={cn(
            "absolute z-10 flex size-9 items-center justify-center rounded-full bg-black/60 text-white shadow-md backdrop-blur-md transition hover:bg-black/80 focus-visible:outline-hidden",
            unmutePosition === "top-right"
              ? "top-3 right-3"
              : "bottom-14 right-3"
          )}
        >
          {isMuted ? (
            <VolumeX className="size-4.5" aria-hidden="true" />
          ) : (
            <Volume2 className="size-4.5" aria-hidden="true" />
          )}
        </button>
      )}
    </div>
  );
}
