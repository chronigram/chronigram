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
  previewUrl: string;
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
  const [rejections, setRejections] = useState<RejectedFile[]>([]);
  const [caption, setCaption] = useState("");

  const imagesRef = useRef(images);
  imagesRef.current = images;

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
    const accepted: SelectedImage[] = [];
    for (const file of files) {
      const reason = validateImageFile(file);
      if (reason) {
        rejected.push({ name: file.name, reason });
        continue;
      }
      if (imagesRef.current.length + accepted.length >= MAX_MEDIA_PER_POST) {
        rejected.push({ name: file.name, reason: POST_MEDIA_MESSAGE });
        continue;
      }
      accepted.push({
        id: crypto.randomUUID(),
        file,
        previewUrl: URL.createObjectURL(file)
      });
    }

    setRejections(rejected);
    if (accepted.length > 0) {
      setImages(current => [...current, ...accepted]);
    }
  }

  function removeImage(id: string) {
    setImages(current => {
      const target = current.find(image => image.id === id);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return current.filter(image => image.id !== id);
    });
  }

  function clearAll() {
    for (const image of images) URL.revokeObjectURL(image.previewUrl);
    setImages([]);
    setRejections([]);
    setCaption("");
  }

  function submit() {
    if (!session || images.length === 0) return;
    postQueue.submitPost(
      session.user.id,
      caption,
      images.map(image => image.file)
    );
    navigate(user?.username ? `/u/${user.username}` : "/");
  }

  return {
    images,
    rejections,
    caption,
    setCaption,
    inputRef,
    openFilePicker,
    handleSelect,
    removeImage,
    clearAll,
    submit
  };
}
