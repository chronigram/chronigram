import { useLayoutEffect, useRef, useState } from "react";

import { cn } from "cn";
import { Link } from "react-router";

import type { TimelineItemView } from "@/backend/modules/posts/model";
import { PostCover } from "@/frontend/components/media/PostCover";
import { PostMenu } from "@/frontend/components/post/PostMenu";
import { ReactionChips } from "@/frontend/components/reactions/ReactionChips";
import {
  Avatar,
  AvatarFallback,
  AvatarImage
} from "@/frontend/components/ui/avatar";
import {
  formatAbsoluteDateTime,
  formatRelativeTime
} from "@/frontend/lib/date";
import { mediaUrl } from "@/frontend/lib/media";
import { initials } from "@/frontend/lib/string";

export function TimelineCard({ item }: { item: TimelineItemView }) {
  return (
    <article className="flex flex-col gap-3">
      <div className="flex items-center gap-2.5">
        <Avatar size="lg" className="ring-1 ring-border">
          {item.author.avatar?.variants?.thumb && (
            <AvatarImage
              src={mediaUrl(item.author.avatar.variants.thumb)}
              alt=""
            />
          )}
          <AvatarFallback>{initials(item.author.name)}</AvatarFallback>
        </Avatar>
        <div className="flex min-w-0 flex-1 flex-col gap-px leading-tight">
          <div className="flex min-w-0 items-baseline gap-1.5">
            {item.author.username ? (
              <>
                <Link
                  to={`/u/${item.author.username}`}
                  className="min-w-0 truncate text-sm font-semibold tracking-tight hover:underline underline-offset-2"
                >
                  {item.author.name}
                </Link>
                <span className="shrink-0 text-xs text-muted-foreground">
                  @{item.author.username}
                </span>
              </>
            ) : (
              <span className="min-w-0 truncate text-sm font-semibold tracking-tight">
                {item.author.name}
              </span>
            )}
          </div>
          <time
            dateTime={item.createdAt}
            title={formatAbsoluteDateTime(item.createdAt)}
            className="text-[11.5px] text-muted-foreground"
          >
            {formatRelativeTime(item.createdAt)} ago
          </time>
        </div>
        <PostMenu post={{ ...item, media: [item.cover] }} />
      </div>

      <PostCover
        post={item}
        shape="natural"
        variant="small"
        letterbox={item.letterboxStyle}
      />

      {item.caption && <TimelineCaption text={item.caption} />}

      <ReactionChips
        targetType="post"
        targetId={item.id}
        reactions={item.reactions}
        showUsers
      />
    </article>
  );
}

function TimelineCaption({ text }: { text: string }) {
  const [expanded, setExpanded] = useState(false);
  const [clampable, setClampable] = useState(false);
  const pRef = useRef<HTMLParagraphElement>(null);

  useLayoutEffect(() => {
    const p = pRef.current;
    if (!p) return;
    const check = () => {
      if (!expanded) {
        setClampable(p.scrollHeight > p.clientHeight + 1);
      }
    };
    check();
    window.addEventListener("resize", check);
    return () => window.removeEventListener("resize", check);
  }, [text, expanded]);

  return (
    <div className="flex flex-col gap-1.5">
      <div className="relative">
        <p
          ref={pRef}
          className={cn(
            "whitespace-pre-wrap text-sm",
            !expanded && "line-clamp-3"
          )}
        >
          {text}
        </p>
        {!expanded && clampable && (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-x-0 bottom-0 h-[30px] bg-gradient-to-b from-transparent to-background"
          />
        )}
      </div>
      {clampable && (
        <button
          type="button"
          onClick={() => setExpanded(e => !e)}
          aria-expanded={expanded}
          className="self-start text-[12.5px] font-medium text-muted-foreground hover:text-foreground"
        >
          {expanded ? "Show less" : "Show more"}
        </button>
      )}
    </div>
  );
}
