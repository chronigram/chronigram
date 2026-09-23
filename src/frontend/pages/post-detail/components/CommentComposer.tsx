import { useEffect, useRef, useState } from "react";

import { X } from "lucide-react";

import type { CommentView } from "@/backend/modules/comments/model";
import { useCreateComment } from "@/frontend/api/comments/mutation/useCreateComment";
import { Button } from "@/frontend/components/ui/button";
import { Textarea } from "@/frontend/components/ui/textarea";
import { MAX_COMMENT_LENGTH } from "@/shared/comments";

export type ReplyTarget = {
  commentId: string;
  username: string;
};

export function CommentComposer({
  postId,
  replyTarget,
  onClearReply,
  onPosted
}: {
  postId: string;
  replyTarget?: ReplyTarget | null;
  onClearReply?: () => void;
  onPosted?: (comment: CommentView) => void;
}) {
  const [body, setBody] = useState("");
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const createComment = useCreateComment(postId);
  const canSubmit = body.trim().length > 0 && !createComment.isPending;

  useEffect(() => {
    if (replyTarget) {
      textareaRef.current?.focus();
    }
  }, [replyTarget]);

  function submit() {
    if (!canSubmit) return;
    // On failure the draft stays put so it isn't lost to a retry.
    createComment.mutate(
      {
        body,
        ...(replyTarget ? { parentId: replyTarget.commentId } : {})
      },
      {
        onSuccess: comment => {
          setBody("");
          onClearReply?.();
          onPosted?.(comment);
        }
      }
    );
  }

  return (
    <div className="flex flex-col gap-2">
      {replyTarget && (
        <div className="flex items-center justify-between gap-1 rounded bg-muted/60 px-2 py-1 text-xs text-muted-foreground">
          <span>
            Replying to{" "}
            <span className="font-semibold text-foreground">
              @{replyTarget.username}
            </span>
          </span>
          <button
            type="button"
            onClick={onClearReply}
            className="inline-flex items-center justify-center rounded p-0.5 hover:text-foreground"
            aria-label="Cancel reply"
          >
            <X className="size-3" />
          </button>
        </div>
      )}
      <div className="flex items-end gap-2">
        <Textarea
          ref={textareaRef}
          value={body}
          onChange={event => setBody(event.target.value)}
          maxLength={MAX_COMMENT_LENGTH}
          placeholder={
            replyTarget
              ? `Reply to @${replyTarget.username}…`
              : "Add a comment…"
          }
          rows={1}
          className="min-h-10 flex-1"
        />
        <Button
          type="button"
          className="shrink-0"
          disabled={!canSubmit}
          onClick={submit}
        >
          {createComment.isPending ? "Posting…" : "Post"}
        </Button>
      </div>
      {createComment.isError && (
        <p className="text-sm text-destructive">
          Couldn&rsquo;t post — try again
        </p>
      )}
    </div>
  );
}
