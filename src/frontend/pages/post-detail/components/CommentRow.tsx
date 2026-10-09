import { Link } from "react-router";

import type { CommentView } from "@/backend/modules/comments/model";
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

export function CommentRow({
  comment,
  currentUserId,
  isAdmin,
  onReply,
  onDelete
}: {
  comment: CommentView;
  currentUserId?: string;
  isAdmin: boolean;
  onReply: (target: { commentId: string; username: string }) => void;
  onDelete: (target: { id: string; parentId: string | null }) => void;
}) {
  const { author } = comment;
  const canDelete = currentUserId === author.id || isAdmin;
  const authorName = author.username ?? author.name;

  return (
    <div className="flex gap-3">
      <Avatar>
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
          {comment.body}
        </p>
        {comment.media && <CommentMedia media={comment.media} />}
        <div className="mt-1 flex items-center gap-3 text-xs text-muted-foreground">
          <span>{formatRelativeTime(comment.createdAt)}</span>
          <button
            type="button"
            className="font-medium hover:text-foreground hover:underline"
            onClick={() =>
              onReply({ commentId: comment.id, username: authorName })
            }
          >
            Reply
          </button>
          {canDelete && (
            <button
              type="button"
              className="font-medium text-destructive/80 hover:text-destructive hover:underline"
              onClick={() => onDelete({ id: comment.id, parentId: null })}
            >
              Delete
            </button>
          )}
        </div>
        <div className="mt-1.5">
          <ReactionChips
            targetType="comment"
            targetId={comment.id}
            reactions={comment.reactions}
            size="sm"
            showUsers
          />
        </div>
      </div>
    </div>
  );
}
