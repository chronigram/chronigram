import { useEffect, useRef } from "react";

import {
  Avatar,
  AvatarFallback,
  AvatarImage
} from "@/frontend/components/ui/avatar";
import { mediaUrl } from "@/frontend/lib/media";
import { initials } from "@/frontend/lib/string";

import { avatarTint } from "../helpers";

type CaptionReaderProps = {
  isOpen: boolean;
  onClose: () => void;
  post: {
    caption: string;
    createdAt: string;
    author: {
      name: string;
      username?: string | null;
      avatar?: { variants?: { thumb?: string } | null; path: string } | null;
    };
  } | null;
  timeAgoText: string;
};

export function CaptionReader({
  isOpen,
  onClose,
  post,
  timeAgoText
}: CaptionReaderProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const previousActiveElement = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      previousActiveElement.current =
        document.activeElement as HTMLElement | null;
      dialogRef.current?.focus();
    } else if (previousActiveElement.current) {
      previousActiveElement.current.focus();
      previousActiveElement.current = null;
    }
  }, [isOpen]);

  if (!isOpen || !post || !post.caption.trim()) {
    return null;
  }

  const { author } = post;
  const avatarThumb = author.avatar?.variants?.thumb;

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label="Full caption"
      tabIndex={-1}
      onClick={onClose}
      onKeyDown={e => {
        if (e.key === "Escape") {
          e.stopPropagation();
          onClose();
        }
      }}
      className="absolute inset-0 z-30 grid place-content-center bg-black/95 p-6 cursor-pointer text-white animate-in fade-in duration-200 outline-none"
    >
      <div className="w-full max-w-[40rem] mx-auto">
        <div className="flex items-center gap-2.5 mb-3.5">
          <Avatar className="size-8.5 shrink-0 select-none">
            {avatarThumb && <AvatarImage src={mediaUrl(avatarThumb)} />}
            <AvatarFallback
              style={{ backgroundColor: avatarTint(author.name) }}
              className="text-xs font-semibold text-white"
            >
              {initials(author.name)}
            </AvatarFallback>
          </Avatar>
          <div className="min-w-0">
            <div className="text-sm font-semibold truncate leading-tight">
              {author.name}
            </div>
            <div className="text-xs text-white/60 leading-tight">
              {timeAgoText}
            </div>
          </div>
        </div>

        <div className="max-h-[calc(100cqh-280px)] overflow-y-auto scrollbar-none text-[15px] leading-[1.65] whitespace-pre-line wrap-break-word text-white/95">
          {post.caption}
        </div>

        <div className="mt-5 text-center text-xs text-white/50 select-none">
          Tap anywhere to close
        </div>
      </div>
    </div>
  );
}
