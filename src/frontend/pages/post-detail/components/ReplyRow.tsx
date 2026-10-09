import { Link } from "react-router";

import type { ReplyView } from "@/backend/modules/comments/model";
import { ReactionChips } from "@/frontend/components/reactions/ReactionChips";
import {
  Avatar,
  AvatarFallback,
  AvatarImage
} from "@/frontend/components/ui/avatar";
import { formatRelativeTime } from "@/frontend/lib/date";
import { mediaUrl } from "@/frontend/lib/media";
import { initials } from "@/frontend/lib/string";

import { CommentMedia } from "./CommentMedia";

export function ReplyRow({
  reply,
  replies,
  currentUserId,
  isAdmin,
  onReply,
  onDelete
}: {
  reply: ReplyView;
  replies: ReplyView[];
  currentUserId?: string;
  isAdmin: boolean;
  onReply: (target: { commentId: string; username: string }) => void;
  onDelete: (target: { id: string; parentId: string | null }) => void;
}) {
  const { author } = reply;
  const canDelete = currentUserId === author.id || isAdmin;
  const authorName = author.username ?? author.name;

  let replyToUsername: string | null = null;
  if (reply.replyToId) {
    const targetAuthor = replies.find(r => r.id === reply.replyToId)?.author;
    if (targetAuthor) {
      replyToUsername = targetAuthor.username ?? targetAuthor.name;
    }
  }

  return (
    <div className="flex gap-2.5">
      <Avatar size="sm">
        {author.avatar?.variants?.thumb && (
          <AvatarImage src={mediaUrl(author.avatar.variants.thumb)} />
        )}
        <AvatarFallback>{initials(author.name)}</AvatarFallback>
      </Avatar>
      <div className="min-w-0 flex-1">
        <p className="text-sm wrap-break-word">
          {author.username ? (
            <Link
              to={`/u/${author.username}`}
              className="font-semibold hover:underline"
            >
              {author.username}
            </Link>
          ) : (
            <span className="font-semibold">{author.name}</span>
          )}{" "}
          {replyToUsername && (
            <span className="font-normal text-muted-foreground">
              replying to @{replyToUsername}{" "}
            </span>
          )}
          {reply.body}
        </p>
        {reply.media && <CommentMedia media={reply.media} />}
        <div className="mt-1 flex items-center gap-3 text-xs text-muted-foreground">
          <span>{formatRelativeTime(reply.createdAt)}</span>
          <button
            type="button"
            className="font-medium hover:text-foreground hover:underline"
            onClick={() =>
              onReply({ commentId: reply.id, username: authorName })
            }
          >
            Reply
          </button>
          {canDelete && (
            <button
              type="button"
              className="font-medium text-destructive/80 hover:text-destructive hover:underline"
              onClick={() =>
                onDelete({ id: reply.id, parentId: reply.parentId })
              }
            >
              Delete
            </button>
          )}
        </div>
        <div className="mt-1.5">
          <ReactionChips
            targetType="comment"
            targetId={reply.id}
            reactions={reply.reactions}
            size="sm"
            showUsers
          />
        </div>
      </div>
    </div>
  );
}
