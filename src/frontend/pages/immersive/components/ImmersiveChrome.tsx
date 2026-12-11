import { cn } from "cn";
import { X } from "lucide-react";

import {
  Avatar,
  AvatarFallback,
  AvatarImage
} from "@/frontend/components/ui/avatar";
import { mediaUrl } from "@/frontend/lib/media";
import { initials } from "@/frontend/lib/string";

import { avatarTint } from "../helpers";

type ImmersiveChromeProps = {
  post: {
    id: string;
    caption: string;
    createdAt: string;
    mediaCount: number;
    author: {
      name: string;
      username?: string | null;
      avatar?: { variants?: { thumb?: string } | null; path: string } | null;
    };
  } | null;
  mediaIndex: number;
  totalMedia: number;
  timeAgoText: string;
  isHoldingClean: boolean;
  onOpenCaption: () => void;
  onExit: () => void;
};

export function ImmersiveChrome({
  post,
  mediaIndex,
  totalMedia,
  timeAgoText,
  isHoldingClean,
  onOpenCaption,
  onExit
}: ImmersiveChromeProps) {
  const author = post?.author;
  const avatarThumb = author?.avatar?.variants?.thumb;

  return (
    <div
      className={cn(
        "absolute inset-x-0 top-0 z-20 pt-[calc(10px+env(safe-area-inset-top))] px-3 md:px-5 pb-9 bg-linear-to-b from-black/60 to-transparent pointer-events-none transition-opacity duration-200",
        isHoldingClean ? "opacity-0 pointer-events-none" : "opacity-100"
      )}
    >
      {/* Segment bar for multi-photo post */}
      {post && totalMedia > 1 && (
        <div className="flex gap-[3px] h-[3px] mb-2.5 w-full">
          {Array.from({ length: totalMedia }).map((_, i) => {
            const isSeen = i < mediaIndex;
            const isOn = i === mediaIndex;
            return (
              <span
                key={i}
                className={cn(
                  "flex-1 rounded-full transition-colors duration-200",
                  isOn ? "bg-white" : isSeen ? "bg-white/60" : "bg-white/30"
                )}
              />
            );
          })}
        </div>
      )}

      <div className="flex items-center gap-2.5">
        {post && author && (
          <div className="min-w-0 flex-1 flex items-center gap-2.5">
            <Avatar className="size-8.5 shrink-0 ring-1.5 ring-white/85 select-none">
              {avatarThumb && <AvatarImage src={mediaUrl(avatarThumb)} />}
              <AvatarFallback
                style={{ backgroundColor: avatarTint(author.name) }}
                className="text-xs font-semibold text-white"
              >
                {initials(author.name)}
              </AvatarFallback>
            </Avatar>

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 text-sm text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.5)]">
                <span className="min-w-0 font-semibold truncate">
                  {author.name}
                </span>
                <span className="flex-none text-[12.5px] text-white/70">
                  · {timeAgoText}
                </span>
              </div>

              {post.caption.trim().length > 0 && (
                <button
                  type="button"
                  className={cn(
                    "relative mt-0.5 block w-full text-left cursor-pointer after:content-[''] after:absolute after:-top-2 after:-bottom-5 after:inset-x-0",
                    isHoldingClean
                      ? "pointer-events-none"
                      : "pointer-events-auto"
                  )}
                  onClick={e => {
                    e.stopPropagation();
                    onOpenCaption();
                  }}
                >
                  <span className="text-[12.5px] leading-snug text-white/85 line-clamp-2 drop-shadow-[0_1px_2px_rgba(0,0,0,0.5)] whitespace-pre-line wrap-break-word">
                    {post.caption}
                  </span>
                </button>
              )}
            </div>
          </div>
        )}

        <button
          type="button"
          aria-label="Exit immersive mode"
          onClick={onExit}
          className={cn(
            "flex-none size-9.5 rounded-full bg-black/40 hover:bg-black/60 text-white grid place-items-center cursor-pointer transition-colors ml-auto",
            isHoldingClean ? "pointer-events-none" : "pointer-events-auto"
          )}
        >
          <X className="size-5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
