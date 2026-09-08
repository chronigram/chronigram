import type { CommentView } from "@/backend/modules/comments/model";
import { Button } from "@/frontend/components/ui/button";

export function PostedCommentsAck({
  comments,
  onViewAtTop
}: {
  comments: CommentView[];
  onViewAtTop: () => void;
}) {
  if (comments.length === 0) return null;
  const latest = comments[comments.length - 1]!;

  return (
    <div className="mb-2 flex animate-in fade-in slide-in-from-bottom-2 duration-200 items-center gap-3 rounded-lg border bg-muted/50 px-3 py-2">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm">
          {comments.length === 1
            ? latest.body
            : `You added ${comments.length} comments`}
        </p>
        {comments.length === 1 ? (
          <p className="text-xs text-muted-foreground">Comment posted</p>
        ) : null}
      </div>
      <Button
        variant="ghost"
        size="sm"
        className="shrink-0"
        onClick={onViewAtTop}
      >
        View
      </Button>
    </div>
  );
}
