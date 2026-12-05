import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ChangeEvent, ClipboardEvent } from "react";

import type { CommentView } from "@/backend/modules/comments/model";
import type { GifPickerItem } from "@/backend/modules/gifs/model";
import { useSession } from "@/frontend/api/auth";
import { useCreateComment } from "@/frontend/api/comments/mutation/useCreateComment";
import { useResolveGif } from "@/frontend/api/gifs/mutation/useResolveGif";
import { useUploadMedia } from "@/frontend/api/media/mutation/useUploadMedia";
import { useMediaCapabilities } from "@/frontend/api/media/query/useMediaCapabilities";
import { useUser } from "@/frontend/api/users/query/useUser";
import {
  convertHeicFile,
  isHeicFile
} from "@/frontend/components/upload-manager/image/heic";
import { ensureServerDecodable } from "@/frontend/components/upload-manager/image/reencode";
import { validatePickedImageFile } from "@/frontend/components/upload-manager/queue/manager";
import { apiErrorMessage } from "@/frontend/lib/api-error";
import { extractPastedImage } from "@/frontend/lib/clipboard";
import { MAX_COMMENT_LENGTH } from "@/shared/comments";
import type { GifSearchProvider, ParsedGifUrl } from "@/shared/gifs";

import type { ReplyTarget } from "../components/CommentComposer";
import {
  applyPastedGifExtraction,
  applySubmitGifExtraction,
  applyWhitespaceGifExtraction,
  fetchGifAsFile,
  restoreGifToken
} from "../helpers";

interface CommentAttachment {
  file: File | null;
  previewUrl: string | null;
  mediaId: string | null;
}

interface GifRecovery {
  expectedBody: string;
  restoreToken: string;
  restoreIndex: number;
  restoreBody?: string;
}

export function canSubmitComment(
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
  const { data: session } = useSession();
  const { data: user } = useUser();
  const autoEmbedGifs = user?.autoEmbedGifs ?? true;
  const decodable = useMediaCapabilities();
  const [body, setBody] = useState("");
  const [attachment, setAttachment] = useState<CommentAttachment | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isPreparing, setIsPreparing] = useState(false);
  const [isSubmittingGif, setIsSubmittingGif] = useState(false);

  const isProcessingRef = useRef(false);
  const requestIdRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);
  const previewUrlRef = useRef<string | null>(null);
  const failedGifUrlsRef = useRef<Set<string>>(new Set());
  const pendingCursorRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const resolveGifMutation = useResolveGif();
  const uploadMediaMutation = useUploadMedia();
  const createCommentMutation = useCreateComment(postId);

  const isUploading = uploadMediaMutation.isPending;
  const isPosting = createCommentMutation.isPending;
  const canAttach =
    !isProcessingRef.current && !attachment && !isUploading && !isPreparing;

  const canSubmit = canSubmitComment(
    body,
    attachment?.mediaId,
    isUploading || isPosting || isPreparing || isSubmittingGif
  );

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
      }
    };
  }, []);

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
    requestIdRef.current += 1;
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    isProcessingRef.current = false;
    setIsPreparing(false);
    setIsSubmittingGif(false);
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
    setAttachment(null);
    setUploadError(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  }

  function setPreviewUrl(file: File): string {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
    }
    const url = URL.createObjectURL(file);
    previewUrlRef.current = url;
    return url;
  }

  function restoreStrippedGif(recovery?: GifRecovery) {
    if (!recovery) return;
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

  async function ingestPreparedOrFetchedFile(options: {
    initialAttachment: CommentAttachment;
    loadFile: (signal: AbortSignal) => Promise<File>;
    fallbackError: string;
    recovery?: GifRecovery;
    silentError?: boolean;
    onFailed?: () => void;
    onUploaded?: (mediaId: string) => void;
  }) {
    const userId = session?.user?.id;
    if (!userId) {
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
        previewUrlRef.current = null;
      }
      setIsSubmittingGif(false);
      restoreStrippedGif(options.recovery);
      if (!options.silentError) {
        setUploadError("You must be signed in to attach an image");
      }
      return;
    }

    const requestId = ++requestIdRef.current;
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setAttachment(options.initialAttachment);
    setUploadError(null);
    isProcessingRef.current = true;
    setIsPreparing(true);

    let phase: "prepare" | "upload" = "prepare";

    try {
      const workingFile = await options.loadFile(controller.signal);
      if (requestIdRef.current !== requestId || controller.signal.aborted) {
        return;
      }

      if (!previewUrlRef.current) {
        const previewUrl = setPreviewUrl(workingFile);
        setAttachment({ file: workingFile, previewUrl, mediaId: null });
      }

      const prepared = await ensureServerDecodable(workingFile, decodable);
      if (requestIdRef.current !== requestId || controller.signal.aborted) {
        return;
      }

      setAttachment(prev => (prev ? { ...prev, file: prepared } : null));
      setIsPreparing(false);
      phase = "upload";

      const media = await uploadMediaMutation.mutateAsync({
        file: prepared,
        expectedUploaderId: userId,
        signal: controller.signal
      });
      if (requestIdRef.current !== requestId || controller.signal.aborted) {
        return;
      }

      setAttachment(prev => (prev ? { ...prev, mediaId: media.id } : null));
      options.onUploaded?.(media.id);
    } catch (err) {
      if (requestIdRef.current !== requestId || controller.signal.aborted) {
        return;
      }
      clearAttachment();
      restoreStrippedGif(options.recovery);
      if (options.silentError) {
        options.onFailed?.();
      } else {
        setUploadError(
          apiErrorMessage(
            err,
            phase === "upload" ? "Upload failed" : options.fallbackError
          )
        );
      }
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      if (requestIdRef.current === requestId) {
        isProcessingRef.current = false;
        setIsPreparing(false);
        setIsSubmittingGif(false);
      }
    }
  }

  async function handleFileSelect(file: File) {
    if (!canAttach) return;

    const validationError = validatePickedImageFile(file);
    if (validationError) {
      setUploadError(validationError);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
      return;
    }

    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }

    const isHeic = isHeicFile(file);
    const initialAttachment: CommentAttachment = isHeic
      ? { file, previewUrl: null, mediaId: null }
      : { file, previewUrl: setPreviewUrl(file), mediaId: null };

    await ingestPreparedOrFetchedFile({
      initialAttachment,
      loadFile: async signal => {
        if (!isHeic) return file;
        const converted = await convertHeicFile(file, { signal });
        return converted.file;
      },
      fallbackError: "Failed to process image"
    });
  }

  function startGifIngest(parsed: ParsedGifUrl, recovery: GifRecovery) {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }

    void ingestPreparedOrFetchedFile({
      initialAttachment: { file: null, previewUrl: null, mediaId: null },
      loadFile: signal =>
        fetchGifAsFile(parsed, { resolveUrl: resolveGifUrl, signal }),
      fallbackError: "Could not embed GIF",
      recovery,
      silentError: true,
      onFailed: () => failedGifUrlsRef.current.add(parsed.sourceUrl)
    });
  }

  function handleGifSelect(gif: GifPickerItem, provider: GifSearchProvider) {
    if (!canAttach) return;

    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }

    const parsed: ParsedGifUrl = {
      kind: "direct",
      provider,
      sourceUrl: gif.media.url,
      mediaUrl: gif.media.url
    };

    void ingestPreparedOrFetchedFile({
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

    if (!isComposing && autoEmbedGifs && canAttach) {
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
      if (!canAttach) {
        setUploadError("Remove the attached image first");
        return;
      }
      handleFileSelect(file);
      return;
    }

    if (!autoEmbedGifs || !canAttach) return;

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
    if (!canSubmit || isProcessingRef.current) return;

    if (autoEmbedGifs && !attachment) {
      const extracted = applySubmitGifExtraction(body);
      if (
        extracted &&
        !failedGifUrlsRef.current.has(extracted.parsed.sourceUrl)
      ) {
        if (previewUrlRef.current) {
          URL.revokeObjectURL(previewUrlRef.current);
          previewUrlRef.current = null;
        }
        const originalBody = body;
        setIsSubmittingGif(true);
        void ingestPreparedOrFetchedFile({
          initialAttachment: { file: null, previewUrl: null, mediaId: null },
          loadFile: signal =>
            fetchGifAsFile(extracted.parsed, {
              resolveUrl: resolveGifUrl,
              signal
            }),
          fallbackError: "Could not embed GIF",
          silentError: true,
          onFailed: () => {
            failedGifUrlsRef.current.add(extracted.parsed.sourceUrl);
            postComment(originalBody.trim(), null);
          },
          onUploaded: mediaId => {
            setBody(extracted.strippedBody);
            postComment(extracted.strippedBody, mediaId);
          }
        });
        return;
      }
    }

    postComment(body.trim(), attachment?.mediaId ?? null);
  }

  return {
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
    isPostError: createCommentMutation.isError
  };
}
