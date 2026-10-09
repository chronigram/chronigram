import { ImagePlus, Loader2, X } from "lucide-react";

import type { CommentView } from "@/backend/modules/comments/model";
import { Button } from "@/frontend/components/ui/button";
import { Textarea } from "@/frontend/components/ui/textarea";
import { MAX_COMMENT_LENGTH } from "@/shared/comments";
import { ACCEPTED_IMAGE_TYPES_ACCEPT } from "@/shared/media";

import { useCommentComposer } from "../hooks/useCommentComposer";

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
  const {
    body,
    setBody,
    attachment,
    uploadError,
    isUploading,
    isPosting,
    canSubmit,
    fileInputRef,
    textareaRef,
    handleFileSelect,
    handlePaste,
    clearAttachment,
    submit,
    isPostError
  } = useCommentComposer({
    postId,
    replyTarget,
    onClearReply,
    onPosted
  });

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

      {attachment && (
        <div className="flex items-center gap-2">
          <div className="relative inline-flex items-center gap-2 rounded-lg border bg-muted/40 p-1.5 pr-2">
            <div className="relative size-12 overflow-hidden rounded-md border bg-muted">
              <img
                src={attachment.previewUrl}
                alt="Attachment preview"
                className="size-full object-cover"
              />
              {isUploading && (
                <div className="absolute inset-0 flex items-center justify-center bg-black/50 text-white">
                  <Loader2 className="size-4 animate-spin" />
                </div>
              )}
            </div>
            <div className="min-w-0">
              <p className="max-w-[160px] truncate text-xs font-medium text-foreground">
                {attachment.file.name}
              </p>
              <p className="text-[10px] text-muted-foreground">
                {isUploading ? "Uploading…" : "Attached"}
              </p>
            </div>
            <button
              type="button"
              onClick={clearAttachment}
              className="inline-flex size-5 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
              aria-label="Remove attached image"
            >
              <X className="size-3.5" />
            </button>
          </div>
        </div>
      )}

      <div className="flex items-end gap-2">
        <input
          ref={fileInputRef}
          type="file"
          accept={ACCEPTED_IMAGE_TYPES_ACCEPT}
          className="hidden"
          onChange={event => {
            const file = event.target.files?.[0];
            if (file) {
              handleFileSelect(file);
            }
          }}
        />

        <Textarea
          ref={textareaRef}
          value={body}
          onChange={event => setBody(event.target.value)}
          onPaste={handlePaste}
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
          variant="outline"
          size="icon"
          className="shrink-0"
          disabled={Boolean(attachment) || isUploading}
          onClick={() => fileInputRef.current?.click()}
          aria-label="Attach image"
        >
          <ImagePlus className="size-4" />
        </Button>

        <Button
          type="button"
          className="shrink-0"
          disabled={!canSubmit}
          onClick={submit}
        >
          {isPosting ? "Posting…" : "Post"}
        </Button>
      </div>

      {uploadError && <p className="text-xs text-destructive">{uploadError}</p>}

      {isPostError && (
        <p className="text-sm text-destructive">
          Couldn&rsquo;t post — try again
        </p>
      )}
    </div>
  );
}
