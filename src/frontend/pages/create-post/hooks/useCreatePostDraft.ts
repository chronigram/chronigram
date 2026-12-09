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
import {
  isPristine,
  type CropStatusInput
} from "@/frontend/components/crop/crop-status";
import type { CropCommit } from "@/frontend/components/crop/CropOverlay";
import {
  convertHeicFile,
  isHeicFile
} from "@/frontend/components/upload-manager/image/heic";
import { ensureServerDecodable } from "@/frontend/components/upload-manager/image/reencode";
import {
  isVideoFile,
  validatePickedImageFile,
  validateVideoFile,
  type EnqueueInput
} from "@/frontend/components/upload-manager/queue/manager";
import { postQueue } from "@/frontend/components/upload-manager/queue/post-queue";
import type { DeviceCapabilities } from "@/frontend/components/upload-manager/video/capabilities";
import {
  decidePath,
  needsSlowOptimizationWarning,
  REJECT_MESSAGES,
  type VideoOverrides
} from "@/frontend/components/upload-manager/video/policy";
import { captureVideoPoster } from "@/frontend/components/upload-manager/video/poster";
import type { ProbeDetails } from "@/frontend/components/upload-manager/video/probe";
import {
  getCapabilitySnapshot,
  readDevVideoOverrides
} from "@/frontend/components/upload-manager/video/tiers";
import { randomId } from "@/frontend/lib/random";
import {
  HEIC_CONVERSION_FAILED_MESSAGE,
  MAX_PIXELS,
  VIDEO_UNDECODABLE_MESSAGE,
  type MediaKind
} from "@/shared/media";
import {
  detectAnimatedImage,
  detectAnimatedImagePrefix
} from "@/shared/media-animation";
import { MAX_MEDIA_PER_POST } from "@/shared/posts";

export type CropState = CropStatusInput & {
  crop: Point;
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
  probing?: boolean;
  animated?: boolean;
  videoProbe?: ProbeDetails | null;
  slowOptimizeWarning?: boolean;
  crop: CropState;
};

export function evaluatePickedVideoPolicy(
  probe: ProbeDetails,
  deviceCaps: DeviceCapabilities,
  overrides: VideoOverrides = {}
) {
  const snapshot = getCapabilitySnapshot(deviceCaps, {
    webcodecsDecodes: probe.video?.canDecodeNative ?? false,
    nativePlayback: "untested"
  });
  const decision = decidePath(probe, snapshot, overrides);

  if (decision.path === "reject") {
    return {
      ok: false as const,
      reason: REJECT_MESSAGES[decision.reason]
    };
  }

  return {
    ok: true as const,
    slowOptimizeWarning: needsSlowOptimizationWarning(
      probe,
      snapshot,
      decision
    ),
    duration:
      Number.isFinite(probe.duration) && probe.duration > 0
        ? probe.duration
        : undefined,
    mediaSize:
      probe.video &&
      probe.video.displayWidth > 0 &&
      probe.video.displayHeight > 0
        ? {
            width: probe.video.displayWidth,
            height: probe.video.displayHeight
          }
        : null
  };
}

function isAbortError(err: unknown): boolean {
  if (typeof DOMException !== "undefined" && err instanceof DOMException) {
    return err.name === "AbortError";
  }
  if (err instanceof Error) {
    return err.name === "AbortError" || err.name === "ConversionCanceledError";
  }
  return false;
}

export function isVideoItem(image?: SelectedImage | null): boolean {
  return image?.kind === "video";
}

type RejectedFile = {
  name: string;
  reason: string;
};

const ANIMATION_SNIFF_PREFIX_BYTES = 64 * 1024;

async function sniffAnimatedImage(file: File): Promise<boolean> {
  const prefix = new Uint8Array(
    await file.slice(0, ANIMATION_SNIFF_PREFIX_BYTES).arrayBuffer()
  );
  const prefixResult = detectAnimatedImagePrefix(
    prefix,
    file.size <= ANIMATION_SNIFF_PREFIX_BYTES
  );
  if (prefixResult !== null) {
    return prefixResult;
  }
  const buf = await file.arrayBuffer();
  return detectAnimatedImage(new Uint8Array(buf));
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
    const reason = isVideo
      ? validateVideoFile(file)
      : validatePickedImageFile(file);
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
  const probeControllersRef = useRef(new Map<string, AbortController>());
  const urlsRef = useRef(
    new Map<string, { previewUrl: string; posterUrl: string | null }>()
  );

  const clampedSelectedIndex =
    images.length === 0 ? 0 : Math.min(selectedIndex, images.length - 1);

  useEffect(() => {
    if (images.length === 0 && selectedIndex !== 0) {
      setSelectedIndex(0);
    } else if (images.length > 0 && selectedIndex >= images.length) {
      setSelectedIndex(images.length - 1);
    }
  }, [images.length, selectedIndex]);

  function revokeItemUrls(id: string) {
    const urls = urlsRef.current.get(id);
    if (!urls) return;
    if (urls.previewUrl) {
      URL.revokeObjectURL(urls.previewUrl);
    }
    if (urls.posterUrl && urls.posterUrl !== urls.previewUrl) {
      URL.revokeObjectURL(urls.posterUrl);
    }
    urlsRef.current.delete(id);
  }

  function abortItemProbe(id: string) {
    const controller = probeControllersRef.current.get(id);
    if (!controller) return;
    controller.abort();
    probeControllersRef.current.delete(id);
  }

  function rejectAndRemoveProbedItem(
    id: string,
    fileName: string,
    reason: string
  ) {
    if (!urlsRef.current.has(id)) {
      return;
    }
    revokeItemUrls(id);
    const removeIndex = imagesRef.current.findIndex(item => item.id === id);
    setImages(current => current.filter(item => item.id !== id));
    setRejections(prev => [...prev, { name: fileName, reason }]);
    if (removeIndex !== -1) {
      setSelectedIndex(prev =>
        removeIndex < prev ? Math.max(0, prev - 1) : prev
      );
    }
  }

  useEffect(
    () => () => {
      for (const controller of probeControllersRef.current.values()) {
        controller.abort();
      }
      probeControllersRef.current.clear();
      for (const urls of urlsRef.current.values()) {
        if (urls.previewUrl) {
          URL.revokeObjectURL(urls.previewUrl);
        }
        if (urls.posterUrl && urls.posterUrl !== urls.previewUrl) {
          URL.revokeObjectURL(urls.posterUrl);
        }
      }
      urlsRef.current.clear();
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
        const isHeic = !isVideo && isHeicFile(file);
        const id = randomId();
        const previewUrl = isHeic ? "" : URL.createObjectURL(file);
        urlsRef.current.set(id, { previewUrl, posterUrl: null });
        return {
          id,
          kind: isVideo ? "video" : "image",
          originalFile: file,
          previewUrl,
          posterUrl: null,
          duration: undefined,
          probing: isVideo || isHeic ? true : undefined,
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

      const hasVideos = newImages.some(img => img.kind === "video");
      const videoModulesPromise = hasVideos
        ? Promise.all([
            import("@/frontend/components/upload-manager/video/probe"),
            import("@/frontend/components/upload-manager/video/capabilities")
          ])
        : null;

      newImages.forEach(img => {
        if (img.kind === "video") {
          captureVideoPoster(img.originalFile)
            .then(({ poster, meta }) => {
              if (!urlsRef.current.has(img.id)) {
                return;
              }
              let posterUrl: string | null = null;
              if (poster) {
                posterUrl = URL.createObjectURL(poster);
                const prevUrls = urlsRef.current.get(img.id);
                if (prevUrls) {
                  URL.revokeObjectURL(prevUrls.previewUrl);
                  if (
                    prevUrls.posterUrl &&
                    prevUrls.posterUrl !== prevUrls.previewUrl
                  ) {
                    URL.revokeObjectURL(prevUrls.posterUrl);
                  }
                }
                urlsRef.current.set(img.id, {
                  previewUrl: posterUrl,
                  posterUrl
                });
              }
              setImages(current =>
                current.map(item => {
                  if (item.id !== img.id) return item;
                  const next = { ...item };
                  if (poster && posterUrl) {
                    next.posterFile = poster;
                    next.posterUrl = posterUrl;
                    next.previewUrl = posterUrl;
                  }
                  if (meta) {
                    if (Number.isFinite(meta.duration) && meta.duration > 0) {
                      next.duration = meta.duration;
                    }
                    if (meta.width > 0 && meta.height > 0) {
                      next.crop = {
                        ...next.crop,
                        mediaSize: {
                          width: meta.width,
                          height: meta.height
                        }
                      };
                    }
                  }
                  return next;
                })
              );
            })
            .catch(() => {});

          const controller = new AbortController();
          probeControllersRef.current.set(img.id, controller);

          void (async () => {
            try {
              const [{ probeVideo }, { probeVideoCapabilities }] =
                await videoModulesPromise!;
              if (controller.signal.aborted) return;

              const [probe, deviceCaps] = await Promise.all([
                probeVideo(img.originalFile, controller.signal),
                probeVideoCapabilities()
              ]);
              if (controller.signal.aborted) return;

              const overrides = readDevVideoOverrides();
              const result = evaluatePickedVideoPolicy(
                probe,
                deviceCaps,
                overrides
              );

              if (!result.ok) {
                rejectAndRemoveProbedItem(
                  img.id,
                  img.originalFile.name,
                  result.reason
                );
                return;
              }

              setImages(current =>
                current.map(item =>
                  item.id === img.id
                    ? {
                        ...item,
                        probing: false,
                        videoProbe: probe,
                        slowOptimizeWarning: result.slowOptimizeWarning,
                        duration: item.duration ?? result.duration,
                        crop: {
                          ...item.crop,
                          mediaSize: item.crop.mediaSize ?? result.mediaSize
                        }
                      }
                    : item
                )
              );
            } catch (err) {
              if (controller.signal.aborted || isAbortError(err)) {
                return;
              }
              rejectAndRemoveProbedItem(
                img.id,
                img.originalFile.name,
                VIDEO_UNDECODABLE_MESSAGE
              );
            } finally {
              if (probeControllersRef.current.get(img.id) === controller) {
                probeControllersRef.current.delete(img.id);
              }
            }
          })();
        } else if (img.probing) {
          const controller = new AbortController();
          probeControllersRef.current.set(img.id, controller);

          void (async () => {
            try {
              const {
                file: converted,
                width,
                height
              } = await convertHeicFile(img.originalFile, {
                signal: controller.signal
              });
              if (controller.signal.aborted || !urlsRef.current.has(img.id)) {
                return;
              }

              const previewUrl = URL.createObjectURL(converted);
              urlsRef.current.set(img.id, { previewUrl, posterUrl: null });

              setImages(current =>
                current.map(item =>
                  item.id === img.id
                    ? {
                        ...item,
                        originalFile: converted,
                        previewUrl,
                        probing: false,
                        crop: {
                          ...item.crop,
                          mediaSize: { width, height }
                        }
                      }
                    : item
                )
              );
            } catch (err) {
              if (controller.signal.aborted || isAbortError(err)) {
                return;
              }
              const reason =
                err instanceof Error && err.message
                  ? err.message
                  : HEIC_CONVERSION_FAILED_MESSAGE;
              rejectAndRemoveProbedItem(img.id, img.originalFile.name, reason);
            } finally {
              if (probeControllersRef.current.get(img.id) === controller) {
                probeControllersRef.current.delete(img.id);
              }
            }
          })();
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
          sniffAnimatedImage(img.originalFile)
            .then(animated => {
              if (!animated) {
                return;
              }
              if (!urlsRef.current.has(img.id)) {
                return;
              }
              setImages(current =>
                current.map(item =>
                  item.id === img.id ? { ...item, animated: true } : item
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

  function isSelectedCropDisabled(): boolean {
    const selected = images[clampedSelectedIndex];
    return isSubmitting || isVideoItem(selected) || Boolean(selected?.probing);
  }

  function setSelectedAspectMode(mode: AspectRatioMode) {
    if (isSelectedCropDisabled()) return;
    setImages(current =>
      current.map((img, i) =>
        i === clampedSelectedIndex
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
    if (isSelectedCropDisabled()) return;
    setImages(current =>
      current.map((img, i) =>
        i === clampedSelectedIndex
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
    if (isSelectedCropDisabled()) return;
    setImages(current =>
      current.map((img, i) =>
        i === clampedSelectedIndex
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
    if (isSelectedCropDisabled()) return;
    setImages(current =>
      current.map((img, i) => {
        if (i !== clampedSelectedIndex) return img;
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
        i === clampedSelectedIndex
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
    if (isSelectedCropDisabled()) return;
    setHasInteracted(true);
    setImages(current =>
      current.map((img, i) =>
        i === clampedSelectedIndex && !img.crop.interacted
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
    abortItemProbe(id);
    revokeItemUrls(id);
    const removeIndex = images.findIndex(image => image.id === id);
    const nextImages = images.filter(image => image.id !== id);
    setImages(nextImages);

    if (nextImages.length === 0) {
      setSelectedIndex(0);
    } else if (removeIndex !== -1 && removeIndex < clampedSelectedIndex) {
      setSelectedIndex(clampedSelectedIndex - 1);
    } else if (clampedSelectedIndex >= nextImages.length) {
      setSelectedIndex(nextImages.length - 1);
    }
  }

  function clearAll() {
    if (isSubmitting) return;
    for (const controller of probeControllersRef.current.values()) {
      controller.abort();
    }
    probeControllersRef.current.clear();
    for (const image of images) {
      revokeItemUrls(image.id);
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
    if (isSelectedCropDisabled()) return;
    setEditorOpen(true);
  }

  function closeEditor() {
    setEditorOpen(false);
  }

  function applyEditorCrop(commit: CropCommit) {
    if (isSubmitting) return;
    setImages(current =>
      current.map((img, i) =>
        i === clampedSelectedIndex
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
    if (isSelectedCropDisabled()) return;
    setImages(current =>
      current.map((img, i) =>
        i === clampedSelectedIndex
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
