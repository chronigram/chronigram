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
import { formatRelativeTime } from "@/frontend/lib/date";
import { mediaUrl } from "@/frontend/lib/media";
import { initials } from "@/frontend/lib/string";

export function TimelineCard({ item }: { item: TimelineItemView }) {
  return (
    <article className="flex flex-col gap-3">
      <div className="flex items-center gap-2.5">
        <Avatar size="sm">
          {item.author.avatar?.variants?.thumb && (
            <AvatarImage
              src={mediaUrl(item.author.avatar.variants.thumb)}
              alt={item.author.name}
            />
          )}
          <AvatarFallback>{initials(item.author.name)}</AvatarFallback>
        </Avatar>
        <div className="min-w-0 flex-1 leading-tight">
          {item.author.username ? (
            <Link
              to={`/u/${item.author.username}`}
              className="block truncate text-sm font-medium hover:underline"
            >
              {item.author.name}
              <span className="block text-xs font-normal text-muted-foreground">
                @{item.author.username}
              </span>
            </Link>
          ) : (
            <span className="block truncate text-sm font-medium">
              {item.author.name}
            </span>
          )}
        </div>
        <time
          dateTime={item.createdAt}
          className="shrink-0 text-xs text-muted-foreground"
        >
          {formatRelativeTime(item.createdAt)}
        </time>
        <PostMenu post={{ ...item, media: [item.cover] }} />
      </div>

      <PostCover
        post={item}
        shape="natural"
        variant="small"
        letterbox={item.letterboxStyle}
      />

      {item.caption && (
        <p className="whitespace-pre-wrap text-sm">{item.caption}</p>
      )}

      <ReactionChips
        targetType="post"
        targetId={item.id}
        reactions={item.reactions}
        showUsers
      />
    </article>
  );
}
