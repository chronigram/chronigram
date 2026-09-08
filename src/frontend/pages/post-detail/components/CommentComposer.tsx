import { useState } from "react";

import { useCreateComment } from "@/frontend/api/comments/mutation/useCreateComment";
import { Button } from "@/frontend/components/ui/button";
import { Textarea } from "@/frontend/components/ui/textarea";
import { MAX_COMMENT_LENGTH } from "@/shared/comments";

export function CommentComposer({
  postId,
  onPosted
}: {
  postId: string;
  onPosted?: () => void;
}) {
  const [body, setBody] = useState("");
  const createComment = useCreateComment(postId);
  const canSubmit = body.trim().length > 0 && !createComment.isPending;

  function submit() {
    if (!canSubmit) return;
    // On failure the draft stays put so it isn't lost to a retry.
    createComment.mutate(body, {
      onSuccess: () => {
        setBody("");
        onPosted?.();
      }
    });
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-end gap-2">
        <Textarea
          value={body}
          onChange={event => setBody(event.target.value)}
          maxLength={MAX_COMMENT_LENGTH}
          placeholder="Add a comment…"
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
