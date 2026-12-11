import type React from "react";

import { ImagePlus, Loader2, X } from "lucide-react";

import type { CommentView } from "@/backend/modules/comments/model";
import { useGifConfig } from "@/frontend/api/gifs/query/useGifConfig";
import { GifPicker } from "@/frontend/components/gif-picker/GifPicker";
import { Button } from "@/frontend/components/ui/button";
import { MAX_COMMENT_LENGTH } from "@/shared/comments";
import { CLIENT_IMAGE_TYPES_ACCEPT } from "@/shared/media";

import { useCommentComposer } from "./useCommentComposer";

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
  const { data: gifConfig } = useGifConfig();
  const gifProvider = gifConfig?.enabled ? gifConfig.provider : null;
  const {
    body,
    handleBodyChange,
    attachment,
    uploadError,
    isUploading,
    isPosting,
    isPreparing,
    isSubmittingGif,
    canSubmit,
    fileInputRef,
    textareaRef,
    handleFileSelect,
    handlePaste,
    handleGifSelect,
    clearAttachment,
    submit,
    isPostError
  } = useCommentComposer({
    postId,
    replyTarget,
    onClearReply,
    onPosted
  });

  function handleKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      if (event.nativeEvent.isComposing) return;
      event.preventDefault();
      if (canSubmit) {
        submit();
      }
    }
  }

  return (
    <div className="flex flex-col gap-1.5">
      <input
        ref={fileInputRef}
        type="file"
        accept={CLIENT_IMAGE_TYPES_ACCEPT}
        className="hidden"
        onChange={event => {
          const file = event.target.files?.[0];
          if (file) {
            handleFileSelect(file);
          }
        }}
      />

      <div className="relative rounded-2xl border border-input/60 bg-card/90 backdrop-blur focus-within:bg-background/90 focus-within:border-ring/50 focus-within:ring-2 focus-within:ring-ring/20 transition-all duration-150 overflow-hidden">
        {replyTarget && (
          <div className="flex items-center justify-between border-b border-border/40 px-3 py-1.5 text-xs text-muted-foreground bg-muted/20">
            <div className="flex items-center gap-1.5 truncate">
              <span>Replying to</span>
              <span className="font-medium text-foreground">
                @{replyTarget.username}
              </span>
            </div>
            <button
              type="button"
              onClick={onClearReply}
              className="inline-flex size-4 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
              aria-label="Cancel reply"
            >
              <X className="size-3" />
            </button>
          </div>
        )}

        {attachment && (
          <div className="px-3 pt-2.5 pb-1">
            <div className="relative inline-block">
              <div className="relative size-14 overflow-hidden rounded-lg border bg-muted shadow-xs">
                {attachment.previewUrl && (
                  <img
                    src={attachment.previewUrl}
                    alt="Attachment preview"
                    className="size-full object-cover"
                  />
                )}
                {(isUploading || isPreparing) && (
                  <div className="absolute inset-0 flex items-center justify-center bg-black/40 text-white backdrop-blur-[1px]">
                    <Loader2 className="size-4 animate-spin" />
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={clearAttachment}
                className="absolute -top-1.5 -right-1.5 inline-flex size-5 items-center justify-center rounded-full bg-foreground/80 text-background hover:bg-foreground transition-colors shadow-xs"
                aria-label="Remove attached image"
              >
                <X className="size-3" />
              </button>
            </div>
          </div>
        )}

        <div className="flex items-end gap-1.5 p-1.5 pl-3">
          <textarea
            ref={textareaRef}
            value={body}
            onChange={handleBodyChange}
            onKeyDown={handleKeyDown}
            onPaste={handlePaste}
            disabled={isSubmittingGif}
            maxLength={MAX_COMMENT_LENGTH}
            placeholder={
              replyTarget
                ? `Reply to @${replyTarget.username}…`
                : "Add a comment…"
            }
            rows={1}
            className="field-sizing-content min-w-0 flex-1 max-h-32 min-h-[36px] resize-none bg-transparent py-1.5 text-base md:pointer-fine:py-2 md:pointer-fine:text-sm placeholder:text-muted-foreground/70 outline-none border-0 ring-0 focus:outline-none focus:ring-0 disabled:cursor-not-allowed disabled:opacity-50"
          />

          <div className="flex items-center gap-1 pb-0.5 shrink-0">
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              className="size-8 rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
              disabled={Boolean(attachment) || isUploading || isPreparing}
              onClick={() => fileInputRef.current?.click()}
              aria-label="Attach image"
            >
              <ImagePlus className="size-4" />
            </Button>

            {gifProvider && (
              <GifPicker
                provider={gifProvider}
                disabled={Boolean(attachment) || isUploading || isPreparing}
                onSelect={gif => handleGifSelect(gif, gifProvider)}
              />
            )}

            <Button
              type="button"
              size="sm"
              disabled={!canSubmit}
              onClick={submit}
              className="h-8 rounded-full px-3.5 text-xs font-semibold shadow-none transition-all"
            >
              {isPosting || isSubmittingGif ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                "Post"
              )}
            </Button>
          </div>
        </div>
      </div>

      {uploadError && (
        <p role="alert" className="px-1 text-xs text-destructive">
          {uploadError}
        </p>
      )}

      {isPostError && (
        <p role="alert" className="px-1 text-xs text-destructive">
          Couldn't post. Try again.
        </p>
      )}
    </div>
  );
}
