import { useEffect, useRef, useState, type ChangeEvent } from "react";

import type { Area, Point } from "react-easy-crop";
import { useNavigate } from "react-router";

import { useSession } from "@/frontend/api/auth";
import { useMediaCapabilities } from "@/frontend/api/media/query/useMediaCapabilities";
import { useUser } from "@/frontend/api/users/query/useUser";
import type { AspectRatioMode } from "@/frontend/components/crop/constants";
import { loadImageSize } from "@/frontend/components/crop/crop-image";
import type { CropCommit } from "@/frontend/components/crop/CropOverlay";
import { isHeicFile } from "@/frontend/components/upload-manager/image/heic";
import {
  isVideoFile,
  type EnqueueInput
} from "@/frontend/components/upload-manager/queue/manager";
import { postQueue } from "@/frontend/components/upload-manager/queue/post-queue";
import { randomId } from "@/frontend/lib/random";
import {
  ingestSelectedItems,
  type IngestEntry
} from "@/frontend/pages/create-post/draft-ingest";
import {
  createInitialCropState,
  createInitialSelectedImage,
  filterSelectedFiles,
  isVideoItem,
  nextSelectedIndexAfterRemove,
  resolveUploadFile,
  type CropState,
  type RejectedFile,
  type SelectedImage
} from "@/frontend/pages/create-post/draft-media";
import { useDraftMediaResources } from "@/frontend/pages/create-post/hooks/useDraftMediaResources";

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
  const resources = useDraftMediaResources();

  const clampedSelectedIndex =
    images.length === 0 ? 0 : Math.min(selectedIndex, images.length - 1);

  useEffect(() => {
    if (images.length === 0 && selectedIndex !== 0) {
      setSelectedIndex(0);
    } else if (images.length > 0 && selectedIndex >= images.length) {
      setSelectedIndex(images.length - 1);
    }
  }, [images.length, selectedIndex]);

  function updateItemById(
    id: string,
    updater: (item: SelectedImage) => SelectedImage
  ) {
    setImages(current =>
      current.map(item => (item.id === id ? updater(item) : item))
    );
  }

  function rejectAndRemoveProbedItem(
    id: string,
    fileName: string,
    reason: string
  ) {
    if (!resources.hasItem(id)) {
      return;
    }
    resources.revokeUrls(id);
    const removeIndex = imagesRef.current.findIndex(item => item.id === id);
    const nextLength = Math.max(0, imagesRef.current.length - 1);
    setImages(current => current.filter(item => item.id !== id));
    setRejections(prev => [...prev, { name: fileName, reason }]);
    if (removeIndex !== -1) {
      setSelectedIndex(prev =>
        nextSelectedIndexAfterRemove(prev, removeIndex, nextLength)
      );
    }
  }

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
      const entries: IngestEntry[] = accepted.map(file => {
        const isVideo = isVideoFile(file);
        const isHeic = !isVideo && isHeicFile(file);
        const id = randomId();
        const previewUrl = isHeic ? "" : URL.createObjectURL(file);
        resources.registerUrls(id, previewUrl, null);
        const image = createInitialSelectedImage(file, {
          id,
          previewUrl,
          isVideo,
          isHeic
        });
        return { image, isHeic };
      });
      const nextIndex = imagesRef.current.length;
      setImages(current => [...current, ...entries.map(entry => entry.image)]);
      setSelectedIndex(nextIndex);
      ingestSelectedItems(entries, {
        resources,
        updateItemById,
        rejectAndRemoveItem: rejectAndRemoveProbedItem
      });
    }
  }

  function selectImage(index: number) {
    if (isSubmitting) return;
    setSelectedIndex(Math.max(0, Math.min(index, images.length - 1)));
  }

  function isSelectedCropDisabled(): boolean {
    const selected = images[clampedSelectedIndex];
    return isSubmitting || isVideoItem(selected) || Boolean(selected?.probing);
  }

  function updateSelectedCrop(updater: (crop: CropState) => CropState) {
    setImages(current => {
      const target = current[clampedSelectedIndex];
      if (!target) return current;
      const nextCrop = updater(target.crop);
      if (nextCrop === target.crop) return current;
      return current.map((img, i) =>
        i === clampedSelectedIndex ? { ...img, crop: nextCrop } : img
      );
    });
  }

  function setSelectedAspectMode(mode: AspectRatioMode) {
    if (isSelectedCropDisabled()) return;
    updateSelectedCrop(crop => ({
      ...crop,
      mode,
      crop: { x: 0, y: 0 },
      interacted: true
    }));
    setHasInteracted(true);
  }

  function setSelectedZoom(zoom: number) {
    if (isSelectedCropDisabled()) return;
    updateSelectedCrop(crop => ({ ...crop, zoom, interacted: true }));
    setHasInteracted(true);
  }

  function onCropChange(point: Point) {
    if (isSelectedCropDisabled()) return;
    updateSelectedCrop(crop => ({ ...crop, crop: point }));
  }

  function onCropComplete(areaPixels: Area) {
    if (isSelectedCropDisabled()) return;
    updateSelectedCrop(crop =>
      crop.interacted ? { ...crop, croppedAreaPixels: areaPixels } : crop
    );
  }

  function onMediaLoaded(mediaSize: { width: number; height: number }) {
    if (isSubmitting) return;
    updateSelectedCrop(crop => ({ ...crop, mediaSize }));
  }

  function markInteracted() {
    if (isSelectedCropDisabled()) return;
    setHasInteracted(true);
    updateSelectedCrop(crop =>
      crop.interacted ? crop : { ...crop, interacted: true }
    );
  }

  function removeImage(id: string) {
    if (isSubmitting) return;
    resources.abortProbe(id);
    resources.revokeUrls(id);
    const removeIndex = images.findIndex(image => image.id === id);
    const nextImages = images.filter(image => image.id !== id);
    setImages(nextImages);
    setSelectedIndex(
      nextSelectedIndexAfterRemove(
        clampedSelectedIndex,
        removeIndex,
        nextImages.length
      )
    );
  }

  function clearAll() {
    if (isSubmitting) return;
    resources.disposeAll();
    setImages([]);
    setSelectedIndex(0);
    setCaption("");
    setRejections([]);
    setSubmitError(null);
    setHasInteracted(false);
    setEditorOpen(false);
  }

  function openEditor() {
    if (isSelectedCropDisabled()) return;
    setEditorOpen(true);
  }

  function closeEditor() {
    setEditorOpen(false);
  }

  function applyEditorCrop(commit: CropCommit) {
    if (isSubmitting) return;
    updateSelectedCrop(() => ({
      mode: commit.mode,
      zoom: commit.zoom,
      crop: { x: 0, y: 0 },
      croppedAreaPixels: commit.croppedAreaPixels,
      mediaSize: commit.mediaSize,
      interacted: true
    }));
    setSeedVersion(v => v + 1);
    setEditorOpen(false);
    setHasInteracted(true);
  }

  function resetSelectedCrop() {
    if (isSelectedCropDisabled()) return;
    updateSelectedCrop(crop => createInitialCropState(crop.mediaSize));
    setSeedVersion(v => v + 1);
  }

  const isProbing = images.some(img => img.probing === true);
  const hasSlowOptimizeWarning = images.some(
    img => img.slowOptimizeWarning === true
  );

  async function submit() {
    if (!session || images.length === 0 || isSubmitting || isProbing) {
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
            posterFile: image.posterFile,
            videoProbe: image.videoProbe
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

  const selectedImage = images[clampedSelectedIndex] ?? null;

  return {
    images,
    selectedIndex: clampedSelectedIndex,
    selectedImage,
    caption,
    setCaption: updateCaption,
    rejections,
    hasInteracted,
    isProbing,
    hasSlowOptimizeWarning,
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
