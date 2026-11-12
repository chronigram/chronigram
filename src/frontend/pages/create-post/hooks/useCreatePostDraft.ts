import { useEffect, useRef, useState, type ChangeEvent } from "react";

import type { Area, Point } from "react-easy-crop";
import { useNavigate } from "react-router";

import { useSession } from "@/frontend/api/auth";
import { useMediaCapabilities } from "@/frontend/api/media/query/useMediaCapabilities";
import { useUser } from "@/frontend/api/users/query/useUser";
import type { AspectRatioMode } from "@/frontend/components/crop/constants";
import {
  getCroppedFile,
  loadImageSize
} from "@/frontend/components/crop/crop-image";
import type { CropCommit } from "@/frontend/components/crop/CropOverlay";
import {
  isVideoFile,
  validateImageFile,
  validateVideoFile,
  type EnqueueInput
} from "@/frontend/components/upload-manager/manager";
import { postQueue } from "@/frontend/components/upload-manager/post-queue";
import { captureVideoPoster } from "@/frontend/components/upload-manager/poster";
import { ensureServerDecodable } from "@/frontend/components/upload-manager/reencode";
import { randomId } from "@/frontend/lib/random";
import { MAX_PIXELS, type MediaKind } from "@/shared/media";
import { MAX_MEDIA_PER_POST } from "@/shared/posts";

export type CropState = {
  mode: AspectRatioMode;
  zoom: number;
  crop: Point;
  croppedAreaPixels: Area | null;
  mediaSize: { width: number; height: number } | null;
  interacted?: boolean;
};

export type SelectedImage = {
  id: string;
  kind: MediaKind;
  originalFile: File;
  previewUrl: string;
  posterUrl?: string | null;
  posterFile?: File | null;
  duration?: number;
  crop: CropState;
};

export function isVideoItem(image?: SelectedImage | null): boolean {
  return image?.kind === "video";
}

type RejectedFile = {
  name: string;
  reason: string;
};

export function isFullFrame(
  area: Area,
  mediaSize: { width: number; height: number } | null
): boolean {
  if (!mediaSize || mediaSize.width <= 0 || mediaSize.height <= 0) {
    return false;
  }
  const eps = 2;
  return (
    Math.abs(area.x) <= eps &&
    Math.abs(area.y) <= eps &&
    Math.abs(area.width - mediaSize.width) <= eps &&
    Math.abs(area.height - mediaSize.height) <= eps
  );
}

export function isPristine(crop: CropState): boolean {
  if (crop.mode !== "original" || crop.zoom > 1.01) {
    return false;
  }
  if (crop.croppedAreaPixels === null) {
    return true;
  }
  return isFullFrame(crop.croppedAreaPixels, crop.mediaSize);
}

export function shouldShowReset(crop: CropState): boolean {
  return !isPristine(crop);
}

type FilterSelectedFilesResult = {
  accepted: File[];
  rejected: RejectedFile[];
};

export function filterSelectedFiles(
  incomingFiles: File[],
  currentCount: number,
  maxMedia: number = MAX_MEDIA_PER_POST
): FilterSelectedFilesResult {
  const rejected: RejectedFile[] = [];
  const accepted: File[] = [];
  for (const file of incomingFiles) {
    if (currentCount + accepted.length >= maxMedia) {
      break;
    }
    const isVideo = isVideoFile(file);
    const reason = isVideo ? validateVideoFile(file) : validateImageFile(file);
    if (reason) {
      rejected.push({ name: file.name, reason });
      continue;
    }
    accepted.push(file);
  }
  return { accepted, rejected };
}

type ResolveUploadFileInput = {
  image: SelectedImage;
  mediaSize: { width: number; height: number };
  decodable: ReadonlySet<string>;
  cropFile?: (
    sourceUrl: string,
    pixelCrop: Area,
    sourceName: string
  ) => Promise<File>;
  reencode?: (file: File, decodable: ReadonlySet<string>) => Promise<File>;
};

export async function resolveUploadFile({
  image,
  mediaSize,
  decodable,
  cropFile = getCroppedFile,
  reencode = ensureServerDecodable
}: ResolveUploadFileInput): Promise<File> {
  if (isVideoItem(image)) {
    return image.originalFile;
  }

  const effectiveCrop: CropState = image.crop.mediaSize
    ? image.crop
    : { ...image.crop, mediaSize };
  const pristine = isPristine(effectiveCrop);
  const isOversized = mediaSize.width * mediaSize.height > MAX_PIXELS;
  const isDecodable = decodable.has(image.originalFile.type);

  if (pristine && !isDecodable) {
    return await reencode(image.originalFile, decodable);
  }

  if (pristine && !isOversized) {
    return image.originalFile;
  }

  if (pristine && isOversized) {
    const fullFrameArea: Area = {
      x: 0,
      y: 0,
      width: mediaSize.width,
      height: mediaSize.height
    };
    return await cropFile(
      image.previewUrl,
      fullFrameArea,
      image.originalFile.name
    );
  }

  const cropArea: Area = image.crop.croppedAreaPixels ?? {
    x: 0,
    y: 0,
    width: mediaSize.width,
    height: mediaSize.height
  };
  return await cropFile(image.previewUrl, cropArea, image.originalFile.name);
}

export function useCreatePostDraft() {
  const navigate = useNavigate();
  const { data: session } = useSession();
  const { data: user } = useUser();
  const decodable = useMediaCapabilities();
  const inputRef = useRef<HTMLInputElement>(null);

  const [images, setImages] = useState<SelectedImage[]>([]);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [caption, setCaption] = useState("");
  const [rejections, setRejections] = useState<RejectedFile[]>([]);
  const [hasInteracted, setHasInteracted] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [seedVersion, setSeedVersion] = useState(0);

  const imagesRef = useRef(images);
  imagesRef.current = images;

  useEffect(
    () => () => {
      for (const image of imagesRef.current) {
        URL.revokeObjectURL(image.previewUrl);
        if (image.posterUrl && image.posterUrl !== image.previewUrl) {
          URL.revokeObjectURL(image.posterUrl);
        }
      }
    },
    []
  );

  function openFilePicker() {
    if (isSubmitting) return;
    inputRef.current?.click();
  }

  function handleSelect(event: ChangeEvent<HTMLInputElement>) {
    if (isSubmitting) return;
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";

    const { accepted, rejected } = filterSelectedFiles(
      files,
      imagesRef.current.length
    );

    setRejections(rejected);
    if (accepted.length > 0) {
      const newImages: SelectedImage[] = accepted.map(file => {
        const isVideo = isVideoFile(file);
        return {
          id: randomId(),
          kind: isVideo ? "video" : "image",
          originalFile: file,
          previewUrl: URL.createObjectURL(file),
          posterUrl: null,
          duration: undefined,
          crop: {
            mode: "original",
            zoom: 1,
            crop: { x: 0, y: 0 },
            croppedAreaPixels: null,
            mediaSize: null,
            interacted: false
          }
        };
      });
      const nextIndex = imagesRef.current.length;
      setImages(current => [...current, ...newImages]);
      setSelectedIndex(nextIndex);

      newImages.forEach(img => {
        if (img.kind === "video") {
          captureVideoPoster(img.originalFile)
            .then(({ poster, meta }) => {
              const posterUrl = poster ? URL.createObjectURL(poster) : null;
              setImages(current => {
                const exists = current.some(item => item.id === img.id);
                if (!exists) {
                  if (posterUrl) {
                    URL.revokeObjectURL(posterUrl);
                  }
                  return current;
                }
                return current.map(item => {
                  if (item.id !== img.id) return item;
                  const next = { ...item };
                  if (poster && posterUrl) {
                    URL.revokeObjectURL(item.previewUrl);
                    next.posterFile = poster;
                    next.posterUrl = posterUrl;
                    next.previewUrl = posterUrl;
                  }
                  if (meta) {
                    next.duration = meta.duration;
                    next.crop = {
                      ...next.crop,
                      mediaSize: {
                        width: meta.width,
                        height: meta.height
                      }
                    };
                  }
                  return next;
                });
              });
            })
            .catch(() => {});
        } else {
          loadImageSize(img.previewUrl)
            .then(dims => {
              setImages(current =>
                current.map(item =>
                  item.id === img.id && item.crop.mediaSize === null
                    ? { ...item, crop: { ...item.crop, mediaSize: dims } }
                    : item
                )
              );
            })
            .catch(() => {});
        }
      });
    }
  }

  function selectImage(index: number) {
    if (isSubmitting) return;
    setSelectedIndex(Math.max(0, Math.min(index, images.length - 1)));
  }

  function setSelectedAspectMode(mode: AspectRatioMode) {
    if (isSubmitting || isVideoItem(images[selectedIndex])) return;
    setImages(current =>
      current.map((img, i) =>
        i === selectedIndex
          ? {
              ...img,
              crop: {
                ...img.crop,
                mode,
                crop: { x: 0, y: 0 },
                interacted: true
              }
            }
          : img
      )
    );
    setHasInteracted(true);
  }

  function setSelectedZoom(zoom: number) {
    if (isSubmitting || isVideoItem(images[selectedIndex])) return;
    setImages(current =>
      current.map((img, i) =>
        i === selectedIndex
          ? {
              ...img,
              crop: {
                ...img.crop,
                zoom,
                interacted: true
              }
            }
          : img
      )
    );
    setHasInteracted(true);
  }

  function onCropChange(crop: Point) {
    if (isSubmitting || isVideoItem(images[selectedIndex])) return;
    setImages(current =>
      current.map((img, i) =>
        i === selectedIndex
          ? {
              ...img,
              crop: {
                ...img.crop,
                crop
              }
            }
          : img
      )
    );
  }

  function onCropComplete(areaPixels: Area) {
    if (isSubmitting || isVideoItem(images[selectedIndex])) return;
    setImages(current =>
      current.map((img, i) => {
        if (i !== selectedIndex) return img;
        if (!img.crop.interacted) return img;
        return {
          ...img,
          crop: {
            ...img.crop,
            croppedAreaPixels: areaPixels
          }
        };
      })
    );
  }

  function onMediaLoaded(mediaSize: { width: number; height: number }) {
    if (isSubmitting) return;
    setImages(current =>
      current.map((img, i) =>
        i === selectedIndex
          ? {
              ...img,
              crop: {
                ...img.crop,
                mediaSize
              }
            }
          : img
      )
    );
  }

  function markInteracted() {
    if (isSubmitting || isVideoItem(images[selectedIndex])) return;
    setHasInteracted(true);
    setImages(current =>
      current.map((img, i) =>
        i === selectedIndex && !img.crop.interacted
          ? {
              ...img,
              crop: {
                ...img.crop,
                interacted: true
              }
            }
          : img
      )
    );
  }

  function removeImage(id: string) {
    if (isSubmitting) return;
    const target = images.find(image => image.id === id);
    if (target) {
      URL.revokeObjectURL(target.previewUrl);
      if (target.posterUrl && target.posterUrl !== target.previewUrl) {
        URL.revokeObjectURL(target.posterUrl);
      }
    }
    const removeIndex = images.findIndex(image => image.id === id);
    const nextImages = images.filter(image => image.id !== id);
    setImages(nextImages);

    if (nextImages.length === 0) {
      setSelectedIndex(0);
    } else if (removeIndex < selectedIndex) {
      setSelectedIndex(selectedIndex - 1);
    } else if (selectedIndex >= nextImages.length) {
      setSelectedIndex(nextImages.length - 1);
    }
  }

  function clearAll() {
    if (isSubmitting) return;
    for (const image of images) {
      URL.revokeObjectURL(image.previewUrl);
      if (image.posterUrl && image.posterUrl !== image.previewUrl) {
        URL.revokeObjectURL(image.posterUrl);
      }
    }
    setImages([]);
    setSelectedIndex(0);
    setCaption("");
    setRejections([]);
    setSubmitError(null);
    setHasInteracted(false);
    setEditorOpen(false);
  }

  function openEditor() {
    if (isSubmitting || isVideoItem(images[selectedIndex])) return;
    setEditorOpen(true);
  }

  function closeEditor() {
    setEditorOpen(false);
  }

  function applyEditorCrop(commit: CropCommit) {
    if (isSubmitting) return;
    setImages(current =>
      current.map((img, i) =>
        i === selectedIndex
          ? {
              ...img,
              crop: {
                mode: commit.mode,
                zoom: commit.zoom,
                crop: { x: 0, y: 0 },
                croppedAreaPixels: commit.croppedAreaPixels,
                mediaSize: commit.mediaSize,
                interacted: true
              }
            }
          : img
      )
    );
    setSeedVersion(v => v + 1);
    setEditorOpen(false);
    setHasInteracted(true);
  }

  function resetSelectedCrop() {
    if (isSubmitting || isVideoItem(images[selectedIndex])) return;
    setImages(current =>
      current.map((img, i) =>
        i === selectedIndex
          ? {
              ...img,
              crop: {
                mode: "original",
                zoom: 1,
                crop: { x: 0, y: 0 },
                croppedAreaPixels: null,
                mediaSize: img.crop.mediaSize,
                interacted: false
              }
            }
          : img
      )
    );
    setSeedVersion(v => v + 1);
  }

  async function submit() {
    if (!session || images.length === 0 || isSubmitting) {
      return;
    }
    setIsSubmitting(true);
    setSubmitError(null);

    try {
      const filesToUpload: EnqueueInput[] = [];
      for (const image of images) {
        if (isVideoItem(image)) {
          filesToUpload.push({
            file: image.originalFile,
            posterFile: image.posterFile
          });
          continue;
        }

        let mediaSize = image.crop.mediaSize;
        if (!mediaSize) {
          mediaSize = await loadImageSize(image.previewUrl);
        }

        const file = await resolveUploadFile({
          image,
          mediaSize,
          decodable
        });
        filesToUpload.push(file);
      }

      postQueue.submitPost(session.user.id, caption, filesToUpload);
      navigate(user?.username ? `/u/${user.username}` : "/");
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Failed to process image";
      setSubmitError(message);
      setIsSubmitting(false);
    }
  }

  function updateCaption(value: string) {
    if (isSubmitting) return;
    setCaption(value);
  }

  const selectedImage = images[selectedIndex] ?? null;

  return {
    images,
    selectedIndex,
    selectedImage,
    caption,
    setCaption: updateCaption,
    rejections,
    hasInteracted,
    isSubmitting,
    submitError,
    editorOpen,
    seedVersion,
    inputRef,
    openFilePicker,
    handleSelect,
    selectImage,
    setSelectedAspectMode,
    setSelectedZoom,
    onCropChange,
    onCropComplete,
    onMediaLoaded,
    markInteracted,
    removeImage,
    clearAll,
    openEditor,
    closeEditor,
    applyEditorCrop,
    resetSelectedCrop,
    submit
  };
}
