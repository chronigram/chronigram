import { useEffect, useRef, useState, type ChangeEvent } from "react";

import { useNavigate } from "react-router";

import { useSession } from "@/frontend/api/auth";
import { useUser } from "@/frontend/api/users/query/useUser";
import { validateImageFile } from "@/frontend/components/upload-manager/manager";
import { postQueue } from "@/frontend/components/upload-manager/post-queue";
import { MAX_MEDIA_PER_POST, POST_MEDIA_MESSAGE } from "@/shared/posts";

export type SelectedImage = {
  id: string;
  file: File;
  originalFile: File;
  previewUrl: string;
};

type PendingCrop = {
  id: string;
  file: File;
};

type ActiveCrop = {
  keyId: string;
  file: File;
  position: { index: number; total: number };
  isLast: boolean;
};

export type RejectedFile = {
  name: string;
  reason: string;
};

export function useCreatePostDraft() {
  const navigate = useNavigate();
  const { data: session } = useSession();
  const { data: user } = useUser();
  const inputRef = useRef<HTMLInputElement>(null);
  const [images, setImages] = useState<SelectedImage[]>([]);
  const [cropQueue, setCropQueue] = useState<PendingCrop[]>([]);
  const [cropBatchTotal, setCropBatchTotal] = useState(0);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [rejections, setRejections] = useState<RejectedFile[]>([]);
  const [caption, setCaption] = useState("");

  const imagesRef = useRef(images);
  imagesRef.current = images;

  const cropQueueRef = useRef(cropQueue);
  cropQueueRef.current = cropQueue;

  useEffect(
    () => () => {
      for (const image of imagesRef.current) {
        URL.revokeObjectURL(image.previewUrl);
      }
    },
    []
  );

  function openFilePicker() {
    inputRef.current?.click();
  }

  function handleSelect(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";

    const rejected: RejectedFile[] = [];
    const accepted: PendingCrop[] = [];
    for (const file of files) {
      const reason = validateImageFile(file);
      if (reason) {
        rejected.push({ name: file.name, reason });
        continue;
      }
      if (
        imagesRef.current.length +
          cropQueueRef.current.length +
          accepted.length >=
        MAX_MEDIA_PER_POST
      ) {
        rejected.push({ name: file.name, reason: POST_MEDIA_MESSAGE });
        continue;
      }
      accepted.push({
        id: crypto.randomUUID(),
        file
      });
    }

    setRejections(rejected);
    if (accepted.length > 0) {
      setCropBatchTotal(current =>
        cropQueueRef.current.length === 0
          ? accepted.length
          : current + accepted.length
      );
      setCropQueue(current => [...current, ...accepted]);
    }
  }

  function applyCrop(file: File) {
    if (editingId) {
      const target = images.find(img => img.id === editingId);
      if (target) {
        URL.revokeObjectURL(target.previewUrl);
      }
      const previewUrl = URL.createObjectURL(file);
      setImages(current =>
        current.map(img =>
          img.id === editingId
            ? {
                ...img,
                file,
                previewUrl
              }
            : img
        )
      );
      setEditingId(null);
      return;
    }

    const currentQueue = cropQueueRef.current;
    const pending = currentQueue[0];
    if (pending) {
      const newImage: SelectedImage = {
        id: pending.id,
        file,
        originalFile: pending.file,
        previewUrl: URL.createObjectURL(file)
      };
      setImages(current => [...current, newImage]);
      setCropQueue(current => {
        const nextQueue = current.slice(1);
        if (nextQueue.length === 0) {
          setCropBatchTotal(0);
        }
        return nextQueue;
      });
    }
  }

  function cancelCrop() {
    if (editingId) {
      setEditingId(null);
    } else {
      setCropQueue([]);
      setCropBatchTotal(0);
    }
  }

  function recrop(id: string) {
    if (cropQueue.length > 0) {
      return;
    }
    setEditingId(id);
  }

  function removeImage(id: string) {
    if (editingId === id) {
      setEditingId(null);
    }
    const target = images.find(image => image.id === id);
    if (target) {
      URL.revokeObjectURL(target.previewUrl);
    }
    setImages(current => current.filter(image => image.id !== id));
  }

  function clearAll() {
    for (const image of images) {
      URL.revokeObjectURL(image.previewUrl);
    }
    setImages([]);
    setCropQueue([]);
    setCropBatchTotal(0);
    setEditingId(null);
    setRejections([]);
    setCaption("");
  }

  function submit() {
    if (!session || images.length === 0) {
      return;
    }
    postQueue.submitPost(
      session.user.id,
      caption,
      images.map(image => image.file)
    );
    navigate(user?.username ? `/u/${user.username}` : "/");
  }

  const editingImage = images.find(img => img.id === editingId) ?? null;
  const firstPending = cropQueue[0];

  const activeCrop: ActiveCrop | null = editingImage
    ? {
        keyId: `edit-${editingImage.id}`,
        file: editingImage.originalFile,
        position: { index: 1, total: 1 },
        isLast: true
      }
    : firstPending
      ? {
          keyId: firstPending.id,
          file: firstPending.file,
          position: {
            index: Math.max(1, cropBatchTotal - cropQueue.length + 1),
            total: Math.max(1, cropBatchTotal)
          },
          isLast: cropQueue.length === 1
        }
      : null;

  return {
    images,
    cropQueue,
    editingImage,
    activeCrop,
    rejections,
    caption,
    setCaption,
    inputRef,
    openFilePicker,
    handleSelect,
    applyCrop,
    cancelCrop,
    recrop,
    removeImage,
    clearAll,
    submit
  };
}
