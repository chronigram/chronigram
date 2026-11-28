import { useEffect, useRef, useState } from "react";
import type { ClipboardEvent } from "react";

import type { CommentView } from "@/backend/modules/comments/model";
import { useSession } from "@/frontend/api/auth";
import { useCreateComment } from "@/frontend/api/comments/mutation/useCreateComment";
import { useUploadMedia } from "@/frontend/api/media/mutation/useUploadMedia";
import { useMediaCapabilities } from "@/frontend/api/media/query/useMediaCapabilities";
import {
  convertHeicFile,
  isHeicFile
} from "@/frontend/components/upload-manager/image/heic";
import { ensureServerDecodable } from "@/frontend/components/upload-manager/image/reencode";
import { validatePickedImageFile } from "@/frontend/components/upload-manager/queue/manager";
import { apiErrorMessage } from "@/frontend/lib/api-error";
import { extractPastedImage } from "@/frontend/lib/clipboard";

import type { ReplyTarget } from "../components/CommentComposer";

interface CommentAttachment {
  file: File;
  previewUrl: string | null;
  mediaId: string | null;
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
  const decodable = useMediaCapabilities();
  const [body, setBody] = useState("");
  const [attachment, setAttachment] = useState<CommentAttachment | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isPreparing, setIsPreparing] = useState(false);

  const isProcessingRef = useRef(false);
  const requestIdRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);
  const previewUrlRef = useRef<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const uploadMediaMutation = useUploadMedia();
  const createCommentMutation = useCreateComment(postId);

  const isUploading = uploadMediaMutation.isPending;
  const isPosting = createCommentMutation.isPending;

  const canSubmit = canSubmitComment(
    body,
    attachment?.mediaId,
    isUploading || isPosting || isPreparing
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

  function clearAttachment() {
    requestIdRef.current += 1;
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    isProcessingRef.current = false;
    setIsPreparing(false);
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

  async function handleFileSelect(file: File) {
    if (isProcessingRef.current || attachment || isUploading) {
      return;
    }

    const validationError = validatePickedImageFile(file);
    if (validationError) {
      setUploadError(validationError);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
      return;
    }

    const userId = session?.user?.id;
    if (!userId) {
      setUploadError("You must be signed in to attach an image");
      return;
    }

    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }

    const requestId = ++requestIdRef.current;
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    const isHeic = isHeicFile(file);
    if (isHeic) {
      setAttachment({ file, previewUrl: null, mediaId: null });
    } else {
      const previewUrl = URL.createObjectURL(file);
      previewUrlRef.current = previewUrl;
      setAttachment({ file, previewUrl, mediaId: null });
    }
    setUploadError(null);

    isProcessingRef.current = true;
    setIsPreparing(true);

    try {
      let workingFile = file;
      if (isHeic) {
        const converted = await convertHeicFile(file, {
          signal: controller.signal
        });
        workingFile = converted.file;

        if (requestIdRef.current !== requestId || controller.signal.aborted) {
          return;
        }

        const convertedPreviewUrl = URL.createObjectURL(workingFile);
        previewUrlRef.current = convertedPreviewUrl;
        setAttachment({
          file: workingFile,
          previewUrl: convertedPreviewUrl,
          mediaId: null
        });
      }

      const prepared = await ensureServerDecodable(workingFile, decodable);

      if (requestIdRef.current !== requestId || controller.signal.aborted) {
        return;
      }

      setAttachment(prev => (prev ? { ...prev, file: prepared } : null));

      uploadMediaMutation.mutate(
        { file: prepared, expectedUploaderId: userId },
        {
          onSuccess: media => {
            if (requestIdRef.current !== requestId) return;
            setAttachment(prev =>
              prev ? { ...prev, mediaId: media.id } : null
            );
          },
          onError: err => {
            if (requestIdRef.current !== requestId) return;
            clearAttachment();
            setUploadError(apiErrorMessage(err, "Upload failed"));
          }
        }
      );
    } catch (err) {
      if (requestIdRef.current !== requestId || controller.signal.aborted) {
        return;
      }
      const message =
        err instanceof Error && err.message
          ? err.message
          : "Failed to process image";
      clearAttachment();
      setUploadError(message);
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      if (requestIdRef.current === requestId) {
        isProcessingRef.current = false;
        setIsPreparing(false);
      }
    }
  }

  function handlePaste(event: ClipboardEvent<HTMLTextAreaElement>) {
    const file = extractPastedImage(event.clipboardData);
    if (!file) return;
    event.preventDefault();
    if (attachment || isUploading || isPreparing || isProcessingRef.current) {
      setUploadError("Remove the attached image first");
      return;
    }
    handleFileSelect(file);
  }

  function submit() {
    if (!canSubmit) return;

    createCommentMutation.mutate(
      {
        ...(body.trim().length > 0 ? { body: body.trim() } : {}),
        ...(attachment?.mediaId ? { mediaId: attachment.mediaId } : {}),
        ...(replyTarget ? { parentId: replyTarget.commentId } : {})
      },
      {
        onSuccess: comment => {
          setBody("");
          clearAttachment();
          onClearReply?.();
          onPosted?.(comment);
        }
      }
    );
  }

  return {
    body,
    setBody,
    attachment,
    uploadError,
    isUploading,
    isPosting,
    isPreparing,
    canSubmit,
    fileInputRef,
    textareaRef,
    handleFileSelect,
    handlePaste,
    clearAttachment,
    submit,
    isPostError: createCommentMutation.isError
  };
}
