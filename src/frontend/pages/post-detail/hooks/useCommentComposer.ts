import { useEffect, useRef, useState } from "react";
import type { ClipboardEvent } from "react";

import type { CommentView } from "@/backend/modules/comments/model";
import { useSession } from "@/frontend/api/auth";
import { useCreateComment } from "@/frontend/api/comments/mutation/useCreateComment";
import { useUploadMedia } from "@/frontend/api/media/mutation/useUploadMedia";
import { useMediaCapabilities } from "@/frontend/api/media/query/useMediaCapabilities";
import { validateImageFile } from "@/frontend/components/upload-manager/queue/manager";
import { ensureServerDecodable } from "@/frontend/components/upload-manager/reencode";
import { apiErrorMessage } from "@/frontend/lib/api-error";
import { extractPastedImage } from "@/frontend/lib/clipboard";

import type { ReplyTarget } from "../components/CommentComposer";

interface CommentAttachment {
  file: File;
  previewUrl: string;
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

    const validationError = validateImageFile(file);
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
    }

    const previewUrl = URL.createObjectURL(file);
    previewUrlRef.current = previewUrl;
    setAttachment({ file, previewUrl, mediaId: null });
    setUploadError(null);

    isProcessingRef.current = true;
    setIsPreparing(true);

    try {
      const prepared = await ensureServerDecodable(file, decodable);

      if (previewUrlRef.current !== previewUrl) {
        return;
      }

      setAttachment(prev => (prev ? { ...prev, file: prepared } : null));

      uploadMediaMutation.mutate(
        { file: prepared, expectedUploaderId: userId },
        {
          onSuccess: media => {
            setAttachment(prev =>
              prev ? { ...prev, mediaId: media.id } : null
            );
          },
          onError: err => {
            setUploadError(apiErrorMessage(err, "Upload failed"));
            clearAttachment();
          }
        }
      );
    } catch (err) {
      if (previewUrlRef.current !== previewUrl) {
        return;
      }
      const message =
        err instanceof Error ? err.message : "Failed to process image";
      setUploadError(message);
      clearAttachment();
    } finally {
      if (previewUrlRef.current === previewUrl) {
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
