import type { CommentView } from "@/backend/modules/comments/model";
import { Button } from "@/frontend/components/ui/button";

export function ackLabel(comments: CommentView[]): string {
  if (comments.length === 0) return "";
  if (comments.length === 1) return comments[0]!.body;

  const hasRoots = comments.some(c => c.parentId === null);
  const hasReplies = comments.some(c => c.parentId !== null);

  if (hasRoots && hasReplies) {
    return `You added ${comments.length} comments and replies`;
  }
  if (hasReplies) {
    return `You added ${comments.length} replies`;
  }
  return `You added ${comments.length} comments`;
}

export function PostedCommentsAck({
  comments,
  onView
}: {
  comments: CommentView[];
  onView: () => void;
}) {
  if (comments.length === 0) return null;
  const latest = comments[comments.length - 1]!;

  return (
    <div className="mb-2 flex animate-in fade-in slide-in-from-bottom-2 duration-200 items-center gap-3 rounded-lg border bg-muted/50 px-3 py-2">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm">{ackLabel(comments)}</p>
        {comments.length === 1 ? (
          <p className="text-xs text-muted-foreground">
            {latest.parentId ? "Reply posted" : "Comment posted"}
          </p>
        ) : null}
      </div>
      <Button variant="ghost" size="sm" className="shrink-0" onClick={onView}>
        View
      </Button>
    </div>
  );
}
