import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ChangeEvent, ClipboardEvent } from "react";

import type { CommentView } from "@/backend/modules/comments/model";
import type { GifPickerItem } from "@/backend/modules/gifs/model";
import { useCreateComment } from "@/frontend/api/comments/mutation/useCreateComment";
import { useResolveGif } from "@/frontend/api/gifs/mutation/useResolveGif";
import { useUser } from "@/frontend/api/users/query/useUser";
import { extractPastedImage } from "@/frontend/lib/clipboard";
import { MAX_COMMENT_LENGTH } from "@/shared/comments";
import type { GifSearchProvider, ParsedGifUrl } from "@/shared/gifs";

import type { ReplyTarget } from "./CommentComposer";
import {
  applyPastedGifExtraction,
  applySubmitGifExtraction,
  applyWhitespaceGifExtraction,
  fetchGifAsFile,
  restoreGifToken
} from "./helpers";
import { useCommentAttachment } from "./useCommentAttachment";

interface GifRecovery {
  expectedBody: string;
  restoreToken: string;
  restoreIndex: number;
  restoreBody?: string;
}

function canSubmitComment(
  body: string,
  mediaId: string | null | undefined,
  isPending: boolean
): boolean {
  if (isPending) return false;
  return body.trim().length > 0 || Boolean(mediaId);
}

export function useCommentComposer({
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
  const { data: user } = useUser();
  const autoEmbedGifs = user?.autoEmbedGifs ?? true;
  const att = useCommentAttachment();
  const [body, setBody] = useState("");
  const [isSubmittingGif, setIsSubmittingGif] = useState(false);

  const failedGifUrlsRef = useRef<Set<string>>(new Set());
  const pendingCursorRef = useRef<number | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const resolveGifMutation = useResolveGif();
  const createCommentMutation = useCreateComment(postId);

  const isPosting = createCommentMutation.isPending;

  const canSubmit = canSubmitComment(
    body,
    att.attachment?.mediaId,
    att.isUploading || isPosting || att.isPreparing || isSubmittingGif
  );

  useEffect(() => {
    if (replyTarget) {
      textareaRef.current?.focus();
    }
  }, [replyTarget]);

  useLayoutEffect(() => {
    if (pendingCursorRef.current === null || !textareaRef.current) return;
    const cursor = pendingCursorRef.current;
    pendingCursorRef.current = null;
    textareaRef.current.setSelectionRange(cursor, cursor);
  }, [body]);

  function clearAttachment() {
    att.clearAttachment();
    setIsSubmittingGif(false);
  }

  function restoreStrippedGif(recovery: GifRecovery) {
    setBody(current =>
      restoreGifToken(
        current,
        recovery.expectedBody,
        recovery.restoreToken,
        recovery.restoreIndex,
        MAX_COMMENT_LENGTH,
        recovery.restoreBody
      )
    );
  }

  async function resolveGifUrl(
    url: string,
    signal: AbortSignal
  ): Promise<string> {
    const resolved = await resolveGifMutation.mutateAsync({ url, signal });
    return resolved.url;
  }

  function startGifIngest(parsed: ParsedGifUrl, recovery: GifRecovery) {
    void att.ingestFile({
      initialAttachment: { file: null, previewUrl: null, mediaId: null },
      loadFile: signal =>
        fetchGifAsFile(parsed, { resolveUrl: resolveGifUrl, signal }),
      fallbackError: "Could not embed GIF",
      silentError: true,
      onUnauthenticated: () => restoreStrippedGif(recovery),
      onFailed: () => {
        restoreStrippedGif(recovery);
        failedGifUrlsRef.current.add(parsed.sourceUrl);
      }
    });
  }

  function handleGifSelect(gif: GifPickerItem, provider: GifSearchProvider) {
    if (!att.canAttach || att.isBusy()) return;

    const parsed: ParsedGifUrl = {
      kind: "direct",
      provider,
      sourceUrl: gif.media.url,
      mediaUrl: gif.media.url
    };

    void att.ingestFile({
      initialAttachment: {
        file: null,
        previewUrl: gif.preview.url,
        mediaId: null
      },
      loadFile: signal =>
        fetchGifAsFile(parsed, { resolveUrl: resolveGifUrl, signal }),
      fallbackError: "Could not attach GIF",
      silentError: false
    });
  }

  function handleBodyChange(event: ChangeEvent<HTMLTextAreaElement>) {
    const nextValue = event.target.value;
    if (nextValue.trim().length === 0) {
      failedGifUrlsRef.current.clear();
    }
    const nativeEvent = event.nativeEvent as InputEvent | Event;
    const isComposing =
      "isComposing" in nativeEvent && Boolean(nativeEvent.isComposing);

    if (!isComposing && autoEmbedGifs && att.canAttach && !att.isBusy()) {
      const cursor = event.target.selectionStart ?? nextValue.length;
      const extracted = applyWhitespaceGifExtraction(body, nextValue, cursor);
      if (
        extracted &&
        !failedGifUrlsRef.current.has(extracted.parsed.sourceUrl)
      ) {
        if (extracted.nextBody === body) {
          pendingCursorRef.current = null;
          event.target.setSelectionRange(
            extracted.nextCursor,
            extracted.nextCursor
          );
        } else {
          pendingCursorRef.current = extracted.nextCursor;
          setBody(extracted.nextBody);
        }
        startGifIngest(extracted.parsed, {
          expectedBody: extracted.nextBody,
          restoreToken: extracted.restoreToken,
          restoreIndex: extracted.restoreIndex
        });
        return;
      }
    }

    pendingCursorRef.current = null;
    setBody(nextValue);
  }

  function handlePaste(event: ClipboardEvent<HTMLTextAreaElement>) {
    const file = extractPastedImage(event.clipboardData);
    if (file) {
      event.preventDefault();
      if (!att.canAttach || att.isBusy()) {
        att.setUploadError("Remove the attached image first");
        return;
      }
      att.handleFileSelect(file);
      return;
    }

    if (!autoEmbedGifs || !att.canAttach || att.isBusy()) return;

    const pastedText = event.clipboardData?.getData("text/plain");
    if (!pastedText) return;

    const selectionStart = event.currentTarget.selectionStart ?? body.length;
    const selectionEnd = event.currentTarget.selectionEnd ?? body.length;
    const extracted = applyPastedGifExtraction(
      body,
      selectionStart,
      selectionEnd,
      pastedText,
      MAX_COMMENT_LENGTH
    );
    if (!extracted) return;

    if (failedGifUrlsRef.current.has(extracted.parsed.sourceUrl)) {
      return;
    }

    event.preventDefault();
    if (extracted.nextBody === body) {
      pendingCursorRef.current = null;
      event.currentTarget.setSelectionRange(
        extracted.nextCursor,
        extracted.nextCursor
      );
    } else {
      pendingCursorRef.current = extracted.nextCursor;
      setBody(extracted.nextBody);
    }
    startGifIngest(extracted.parsed, {
      expectedBody: extracted.nextBody,
      restoreToken: extracted.restoreToken,
      restoreIndex: extracted.nextCursor,
      restoreBody: extracted.restoreBody
    });
  }

  function postComment(trimmedBody: string, mediaId: string | null) {
    createCommentMutation.mutate(
      {
        ...(trimmedBody.length > 0 ? { body: trimmedBody } : {}),
        ...(mediaId ? { mediaId } : {}),
        ...(replyTarget ? { parentId: replyTarget.commentId } : {})
      },
      {
        onSuccess: comment => {
          failedGifUrlsRef.current.clear();
          setBody("");
          clearAttachment();
          onClearReply?.();
          onPosted?.(comment);
        }
      }
    );
  }

  function submit() {
    if (!canSubmit || att.isBusy()) return;

    if (autoEmbedGifs && !att.attachment) {
      const extracted = applySubmitGifExtraction(body);
      if (
        extracted &&
        !failedGifUrlsRef.current.has(extracted.parsed.sourceUrl)
      ) {
        const originalBody = body;
        setIsSubmittingGif(true);
        void att.ingestFile({
          initialAttachment: { file: null, previewUrl: null, mediaId: null },
          loadFile: signal =>
            fetchGifAsFile(extracted.parsed, {
              resolveUrl: resolveGifUrl,
              signal
            }),
          fallbackError: "Could not embed GIF",
          silentError: true,
          onUnauthenticated: () => setIsSubmittingGif(false),
          onFailed: () => {
            failedGifUrlsRef.current.add(extracted.parsed.sourceUrl);
            postComment(originalBody.trim(), null);
          },
          onUploaded: mediaId => {
            setBody(extracted.strippedBody);
            postComment(extracted.strippedBody, mediaId);
          },
          onSettled: () => setIsSubmittingGif(false)
        });
        return;
      }
    }

    postComment(body.trim(), att.attachment?.mediaId ?? null);
  }

  return {
    body,
    handleBodyChange,
    attachment: att.attachment,
    uploadError: att.uploadError,
    isUploading: att.isUploading,
    isPosting,
    isPreparing: att.isPreparing,
    isSubmittingGif,
    canSubmit,
    fileInputRef: att.fileInputRef,
    textareaRef,
    handleFileSelect: att.handleFileSelect,
    handlePaste,
    handleGifSelect,
    clearAttachment,
    submit,
    isPostError: createCommentMutation.isError
  };
}
