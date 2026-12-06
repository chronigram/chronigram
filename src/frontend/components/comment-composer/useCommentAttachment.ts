import { useEffect, useRef, useState } from "react";

import { useSession } from "@/frontend/api/auth";
import { useUploadMedia } from "@/frontend/api/media/mutation/useUploadMedia";
import { useMediaCapabilities } from "@/frontend/api/media/query/useMediaCapabilities";
import {
  convertHeicFile,
  isHeicFile
} from "@/frontend/components/upload-manager/image/heic";
import { ensureServerDecodable } from "@/frontend/components/upload-manager/image/reencode";
import { validatePickedImageFile } from "@/frontend/components/upload-manager/queue/manager";
import { apiErrorMessage } from "@/frontend/lib/api-error";

interface CommentAttachment {
  file: File | null;
  previewUrl: string | null;
  mediaId: string | null;
}

interface IngestFileOptions {
  initialAttachment: CommentAttachment;
  loadFile: (signal: AbortSignal) => Promise<File>;
  fallbackError: string;
  silentError?: boolean;
  onUnauthenticated?: () => void;
  onFailed?: () => void;
  onUploaded?: (mediaId: string) => void;
  onSettled?: () => void;
}

export function useCommentAttachment() {
  const { data: session } = useSession();
  const decodable = useMediaCapabilities();
  const uploadMediaMutation = useUploadMedia();

  const [attachment, setAttachment] = useState<CommentAttachment | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isPreparing, setIsPreparing] = useState(false);

  const isProcessingRef = useRef(false);
  const requestIdRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);
  const previewUrlRef = useRef<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const isUploading = uploadMediaMutation.isPending;
  const canAttach = !attachment && !isUploading && !isPreparing;

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
        previewUrlRef.current = null;
      }
    };
  }, []);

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

  function setPreviewUrl(file: File): string {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
    }
    const url = URL.createObjectURL(file);
    previewUrlRef.current = url;
    return url;
  }

  async function ingestFile(options: IngestFileOptions) {
    const userId = session?.user?.id;
    if (!userId) {
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
        previewUrlRef.current = null;
      }
      options.onUnauthenticated?.();
      if (!options.silentError) {
        setUploadError("You must be signed in to attach an image");
      }
      return;
    }

    if (
      previewUrlRef.current &&
      previewUrlRef.current !== options.initialAttachment.previewUrl
    ) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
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
      options.onSettled?.();
      options.onFailed?.();
      if (!options.silentError) {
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
        options.onSettled?.();
      }
    }
  }

  function handleFileSelect(file: File) {
    if (!canAttach || isProcessingRef.current) return;

    const validationError = validatePickedImageFile(file);
    if (validationError) {
      setUploadError(validationError);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
      return;
    }

    const isHeic = isHeicFile(file);
    const initialAttachment: CommentAttachment = isHeic
      ? { file, previewUrl: null, mediaId: null }
      : { file, previewUrl: setPreviewUrl(file), mediaId: null };

    void ingestFile({
      initialAttachment,
      loadFile: async signal => {
        if (!isHeic) return file;
        const converted = await convertHeicFile(file, { signal });
        return converted.file;
      },
      fallbackError: "Failed to process image"
    });
  }

  function isBusy() {
    return isProcessingRef.current;
  }

  return {
    attachment,
    uploadError,
    isUploading,
    isPreparing,
    canAttach,
    isBusy,
    fileInputRef,
    handleFileSelect,
    ingestFile,
    clearAttachment,
    setUploadError
  };
}
