import type { MediaView } from "@/backend/modules/media/model";
import { getSessionUserId } from "@/frontend/api/auth";
import { api } from "@/frontend/api/eden";
import { apiErrorMessage } from "@/frontend/lib/api-error";
import { toVideoBlob } from "@/frontend/lib/media";
import { randomId } from "@/frontend/lib/random";
import { ErrorCode } from "@/shared/errors";
import {
  ACCEPTED_IMAGE_TYPES,
  CLIENT_ACCEPTED_VIDEO_TYPES,
  CLIENT_VIDEO_EXTENSIONS,
  MAX_IMAGE_SIZE_BYTES,
  MAX_VIDEO_SIZE_BYTES,
  VIDEO_FILE_MESSAGE,
  VIDEO_PAYLOAD_TOO_LARGE_MESSAGE,
  type MediaKind
} from "@/shared/media";

import { MAX_CONCURRENT } from "./constants";
import { isHeicFile } from "../image/heic";
import type {
  AcquiredNativeVideo,
  NormalizeVideoOptions,
  NormalizeVideoResult
} from "../video/normalize";
import { captureVideoPoster, type VideoPosterResult } from "../video/poster";
import type { ProbeDetails } from "../video/probe";

const VIDEO_UPLOAD_PATH = "/api/media/video";

export type UploadStatus =
  | "queued"
  | "optimizing"
  | "uploading"
  | "done"
  | "error";

export type NativeCaptureSource = {
  url: string;
  onReady: (el: HTMLVideoElement) => void;
};

export type EnqueueInput =
  | File
  | {
      file: File;
      posterFile?: File | null;
      videoProbe?: ProbeDetails | null;
    };

export interface UploadItem {
  id: string;
  ownerId: string;
  kind: MediaKind;
  file: File;
  fileName: string;
  sizeBytes: number;
  previewUrl: string;
  status: UploadStatus;
  mediaId: string | null;
  error: string | null;
  retryable: boolean;
  progress?: number;
  etaSeconds?: number | null;
  stageLabel?: string;
  posterFile?: File | null;
  videoProbe?: ProbeDetails | null;
}

export { isHeicFile };

export function validateImageFile(file: File): string | null {
  if (!(ACCEPTED_IMAGE_TYPES as readonly string[]).includes(file.type)) {
    return "Unsupported image format. Use a JPEG, PNG, GIF, WebP, or AVIF.";
  }
  if (file.size > MAX_IMAGE_SIZE_BYTES) {
    const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
    return `Too large (${sizeMb} MB). Must be ${
      MAX_IMAGE_SIZE_BYTES / (1024 * 1024)
    } MB or smaller`;
  }
  return null;
}

export function validatePickedImageFile(file: File): string | null {
  if (
    !(ACCEPTED_IMAGE_TYPES as readonly string[]).includes(file.type) &&
    !isHeicFile(file)
  ) {
    return "Unsupported image format. Use a JPEG, PNG, GIF, WebP, AVIF, or HEIC.";
  }
  if (file.size > MAX_IMAGE_SIZE_BYTES) {
    const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
    return `Too large (${sizeMb} MB). Must be ${
      MAX_IMAGE_SIZE_BYTES / (1024 * 1024)
    } MB or smaller`;
  }
  return null;
}

export function isVideoFile(file: File): boolean {
  const name = file.name.toLowerCase();
  return (
    (CLIENT_ACCEPTED_VIDEO_TYPES as readonly string[]).includes(file.type) ||
    CLIENT_VIDEO_EXTENSIONS.some(ext => name.endsWith(ext))
  );
}

export function validateVideoFile(file: File): string | null {
  if (!isVideoFile(file)) {
    return VIDEO_FILE_MESSAGE;
  }
  if (file.size > MAX_VIDEO_SIZE_BYTES) {
    return VIDEO_PAYLOAD_TOO_LARGE_MESSAGE;
  }
  return null;
}

type UploadFn = (file: File, ownerId: string) => Promise<MediaView>;
type UploadVideoFn = (
  file: File,
  ownerId: string,
  onProgress?: (progress: number) => void,
  signal?: AbortSignal
) => Promise<MediaView>;
type UploadPosterFn = (mediaId: string, posterFile: File) => Promise<MediaView>;
type CapturePosterFn = (file: File) => Promise<VideoPosterResult | File | null>;
type NormalizeVideoFn = (
  options: NormalizeVideoOptions
) => Promise<NormalizeVideoResult>;

async function defaultNormalizeVideo(
  options: NormalizeVideoOptions
): Promise<NormalizeVideoResult> {
  const { normalizeVideoForUpload } = await import("../video/normalize");
  return normalizeVideoForUpload(options);
}

async function uploadViaApi(file: File, ownerId: string): Promise<MediaView> {
  const { data, error } = await api.media.post({
    file,
    expectedUploaderId: ownerId
  });
  if (error) throw error;
  return data;
}

function uploadVideoViaXhr(
  file: File,
  _ownerId: string,
  onProgress?: (progress: number) => void,
  signal?: AbortSignal
): Promise<MediaView> {
  if (signal?.aborted) {
    return Promise.reject(new DOMException("Aborted", "AbortError"));
  }

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", VIDEO_UPLOAD_PATH);
    xhr.withCredentials = true;

    const contentType = file.type || "application/octet-stream";
    xhr.setRequestHeader("content-type", contentType);

    let settled = false;
    const onAbort = () => {
      xhr.abort();
    };
    const cleanupAbort = () => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener("abort", onAbort);
    };
    if (signal) {
      signal.addEventListener("abort", onAbort, { once: true });
    }

    if (xhr.upload && onProgress) {
      xhr.upload.onprogress = event => {
        if (event.lengthComputable && event.total > 0) {
          onProgress(event.loaded / event.total);
        }
      };
    }

    xhr.onload = () => {
      cleanupAbort();
      try {
        const response = JSON.parse(xhr.responseText);
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve(response as MediaView);
        } else {
          reject(response);
        }
      } catch {
        reject(new Error(`Upload failed with status ${xhr.status}`));
      }
    };

    xhr.onerror = () => {
      cleanupAbort();
      reject(new Error("Network upload failed"));
    };

    xhr.onabort = () => {
      cleanupAbort();
      reject(
        signal?.aborted
          ? new DOMException("Aborted", "AbortError")
          : new Error("Upload aborted")
      );
    };

    xhr.send(file);
  });
}

async function uploadPosterViaApi(
  mediaId: string,
  posterFile: File
): Promise<MediaView> {
  const { data, error } = await api.media({ id: mediaId }).poster.post({
    file: posterFile
  });
  if (error) throw error;
  return data;
}

function isUploadOwnerMismatch(err: unknown): boolean {
  if (err == null || typeof err !== "object") return false;
  const envelope = err as {
    code?: unknown;
    value?: { code?: unknown };
  };
  return (
    envelope.code === ErrorCode.UPLOAD_OWNER_MISMATCH ||
    envelope.value?.code === ErrorCode.UPLOAD_OWNER_MISMATCH
  );
}

function isVideoPolicyError(err: unknown): boolean {
  return err instanceof Error && err.name === "VideoPolicyError";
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

// The module singleton keeps uploads running across route unmounts. Injectable
// dependencies let tests drive the queue and current identity without a server.
export function createUploadManager({
  upload = uploadViaApi,
  uploadVideo = uploadVideoViaXhr,
  uploadPoster = uploadPosterViaApi,
  capturePoster = captureVideoPoster,
  normalizeVideo = defaultNormalizeVideo,
  getCurrentOwnerId
}: {
  upload?: UploadFn;
  uploadVideo?: UploadVideoFn;
  uploadPoster?: UploadPosterFn;
  capturePoster?: CapturePosterFn;
  normalizeVideo?: NormalizeVideoFn;
  getCurrentOwnerId?: () => string | null | undefined;
} = {}) {
  let items: UploadItem[] = [];
  const listeners = new Set<() => void>();
  let nativeCaptureSource: NativeCaptureSource | null = null;
  const nativeCaptureListeners = new Set<() => void>();

  const activeOptimizationIds = new Set<string>();
  const activeUploadIds = new Set<string>();
  const normalizedFiles = new Map<
    string,
    { file: File; didOptimize: boolean }
  >();
  const controllers = new Map<string, AbortController>();

  function setItems(next: UploadItem[]): void {
    items = next;
    for (const listener of listeners) listener();
  }

  function setNativeCaptureSource(next: NativeCaptureSource | null): void {
    nativeCaptureSource = next;
    for (const listener of nativeCaptureListeners) listener();
  }

  function update(id: string, fn: (item: UploadItem) => UploadItem): void {
    const index = items.findIndex(entry => entry.id === id);
    const current = index === -1 ? undefined : items[index];
    if (!current) return;
    const nextItem = fn(current);
    if (nextItem === current) return;
    const next = [...items];
    next[index] = nextItem;
    setItems(next);
  }

  function acquireNativeVideoElement(
    file: File,
    signal?: AbortSignal
  ): Promise<AcquiredNativeVideo> {
    if (signal?.aborted) {
      return Promise.reject(new DOMException("Aborted", "AbortError"));
    }

    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(toVideoBlob(file));
      let released = false;
      let settled = false;

      const release = () => {
        if (released) return;
        released = true;
        URL.revokeObjectURL(url);
        if (nativeCaptureSource === source) {
          setNativeCaptureSource(null);
        }
      };

      const onAbort = () => {
        if (settled) return;
        settled = true;
        signal?.removeEventListener("abort", onAbort);
        release();
        reject(new DOMException("Aborted", "AbortError"));
      };

      const source: NativeCaptureSource = {
        url,
        onReady: (el: HTMLVideoElement) => {
          if (settled) return;
          settled = true;
          signal?.removeEventListener("abort", onAbort);
          resolve({ video: el, release });
        }
      };

      if (signal) {
        signal.addEventListener("abort", onAbort, { once: true });
      }
      setNativeCaptureSource(source);
    });
  }

  function checkSessionOwner(item: UploadItem): boolean {
    const ownerId = getCurrentOwnerId?.();
    if (ownerId !== undefined && ownerId !== item.ownerId) {
      update(item.id, it => ({
        ...it,
        status: "error",
        error: "Not uploaded. Your session changed",
        retryable: false
      }));
      return false;
    }
    return true;
  }

  function pump(): void {
    for (const item of [...items]) {
      if (activeOptimizationIds.size >= 1) break;
      if (
        item.kind === "video" &&
        item.status === "queued" &&
        !normalizedFiles.has(item.id) &&
        !activeOptimizationIds.has(item.id)
      ) {
        startOptimization(item);
      }
    }

    for (const item of [...items]) {
      if (activeUploadIds.size >= MAX_CONCURRENT) break;
      if (item.status !== "queued") continue;
      if (item.kind === "video" && !normalizedFiles.has(item.id)) continue;
      if (activeUploadIds.has(item.id)) continue;
      startUpload(item);
    }
  }

  function startOptimization(item: UploadItem): void {
    if (!checkSessionOwner(item)) return;

    const controller = new AbortController();
    controllers.set(item.id, controller);
    activeOptimizationIds.add(item.id);

    normalizeVideo({
      file: item.file,
      probe: item.videoProbe,
      acquireNativeVideoElement: videoFile =>
        acquireNativeVideoElement(videoFile, controller.signal),
      onStage: stage => {
        if (controller.signal.aborted || !activeOptimizationIds.has(item.id)) {
          return;
        }
        if (stage === "optimizing") {
          update(item.id, it => ({
            ...it,
            status: "optimizing",
            progress: 0,
            etaSeconds: null,
            stageLabel: "Optimizing video"
          }));
        }
      },
      onProgress: state => {
        if (controller.signal.aborted || !activeOptimizationIds.has(item.id)) {
          return;
        }
        update(item.id, it => ({
          ...it,
          progress: state.progress,
          etaSeconds: state.etaSeconds
        }));
      },
      signal: controller.signal
    }).then(
      result => {
        activeOptimizationIds.delete(item.id);
        if (controllers.get(item.id) === controller) {
          controllers.delete(item.id);
        }
        const stillExists = items.some(entry => entry.id === item.id);
        if (controller.signal.aborted || !stillExists) {
          pump();
          return;
        }
        normalizedFiles.set(item.id, {
          file: result.file,
          didOptimize: result.didOptimize
        });
        update(item.id, it =>
          it.status === "optimizing"
            ? {
                ...it,
                status: "queued",
                progress: undefined,
                etaSeconds: null,
                stageLabel: undefined
              }
            : it
        );
        pump();
      },
      err => {
        activeOptimizationIds.delete(item.id);
        if (controllers.get(item.id) === controller) {
          controllers.delete(item.id);
        }
        const stillExists = items.some(entry => entry.id === item.id);
        if (controller.signal.aborted || isAbortError(err) || !stillExists) {
          pump();
          return;
        }
        const policyError = isVideoPolicyError(err);
        update(item.id, it => ({
          ...it,
          status: "error",
          retryable: !policyError,
          error: apiErrorMessage(err, "Video optimization failed"),
          etaSeconds: null,
          stageLabel: undefined
        }));
        pump();
      }
    );
  }

  function startUpload(item: UploadItem): void {
    if (!checkSessionOwner(item)) return;

    const controller = new AbortController();
    controllers.set(item.id, controller);
    activeUploadIds.add(item.id);

    update(item.id, it => ({
      ...it,
      status: "uploading",
      progress: it.kind === "video" ? 0 : undefined,
      etaSeconds: undefined,
      stageLabel: undefined
    }));

    if (item.kind === "video") {
      const normalized = normalizedFiles.get(item.id);
      const fileToUpload = normalized?.file ?? item.file;
      const didOptimize = normalized?.didOptimize ?? false;
      const shouldCapturePoster =
        item.posterFile === undefined ||
        (item.posterFile === null && didOptimize);

      const posterPromise: Promise<File | null> = shouldCapturePoster
        ? capturePoster(fileToUpload)
            .then(res =>
              res && typeof res === "object" && "poster" in res
                ? res.poster
                : (res as File | null)
            )
            .catch(err => {
              console.warn("Poster capture failed:", err);
              return null;
            })
        : Promise.resolve(item.posterFile ?? null);

      uploadVideo(
        fileToUpload,
        item.ownerId,
        progress => {
          if (controller.signal.aborted) return;
          update(item.id, it => ({ ...it, progress }));
        },
        controller.signal
      ).then(
        async media => {
          if (
            controller.signal.aborted ||
            !items.some(entry => entry.id === item.id)
          ) {
            activeUploadIds.delete(item.id);
            if (controllers.get(item.id) === controller) {
              controllers.delete(item.id);
            }
            pump();
            return;
          }

          try {
            const posterFile = await posterPromise;
            if (
              posterFile &&
              !controller.signal.aborted &&
              items.some(entry => entry.id === item.id)
            ) {
              if (!item.posterFile) {
                const posterUrl = URL.createObjectURL(posterFile);
                update(item.id, it => {
                  URL.revokeObjectURL(it.previewUrl);
                  return {
                    ...it,
                    previewUrl: posterUrl
                  };
                });
              }
              await uploadPoster(media.id, posterFile);
            }
          } catch (err) {
            console.warn("Poster upload failed for video", media.id, err);
          } finally {
            activeUploadIds.delete(item.id);
            if (controllers.get(item.id) === controller) {
              controllers.delete(item.id);
            }
          }

          const stillExists = items.some(entry => entry.id === item.id);
          if (controller.signal.aborted || !stillExists) {
            pump();
            return;
          }

          update(item.id, it => ({
            ...it,
            status: "done",
            mediaId: media.id,
            progress: 1,
            etaSeconds: null,
            stageLabel: undefined
          }));
          pump();
        },
        err => {
          activeUploadIds.delete(item.id);
          if (controllers.get(item.id) === controller) {
            controllers.delete(item.id);
          }
          const stillExists = items.some(entry => entry.id === item.id);
          if (controller.signal.aborted || isAbortError(err) || !stillExists) {
            pump();
            return;
          }
          const ownerMismatch = isUploadOwnerMismatch(err);
          update(item.id, it => ({
            ...it,
            status: "error",
            error: apiErrorMessage(err, "Upload failed"),
            retryable: !ownerMismatch,
            etaSeconds: null,
            stageLabel: undefined
          }));
          pump();
        }
      );
      return;
    }

    upload(item.file, item.ownerId).then(
      media => {
        activeUploadIds.delete(item.id);
        if (controllers.get(item.id) === controller) {
          controllers.delete(item.id);
        }
        const stillExists = items.some(entry => entry.id === item.id);
        if (controller.signal.aborted || !stillExists) {
          pump();
          return;
        }
        update(item.id, it => ({
          ...it,
          status: "done",
          mediaId: media.id
        }));
        pump();
      },
      err => {
        activeUploadIds.delete(item.id);
        if (controllers.get(item.id) === controller) {
          controllers.delete(item.id);
        }
        const stillExists = items.some(entry => entry.id === item.id);
        if (controller.signal.aborted || isAbortError(err) || !stillExists) {
          pump();
          return;
        }
        const ownerMismatch = isUploadOwnerMismatch(err);
        update(item.id, it => ({
          ...it,
          status: "error",
          error: apiErrorMessage(err, "Upload failed"),
          retryable: !ownerMismatch
        }));
        pump();
      }
    );
  }

  function resetRetryableItem(item: UploadItem): UploadItem {
    return item.status === "error" && item.retryable
      ? {
          ...item,
          status: "queued",
          error: null,
          progress: undefined,
          etaSeconds: undefined,
          stageLabel: undefined
        }
      : item;
  }

  function retryMany(ids: readonly string[]): void {
    const idSet = new Set(ids);
    let changed = false;
    const next = items.map(item => {
      if (!idSet.has(item.id)) return item;
      const reset = resetRetryableItem(item);
      if (reset !== item) changed = true;
      return reset;
    });
    if (!changed) return;
    setItems(next);
    pump();
  }

  function removeMany(ids: readonly string[]): void {
    const idSet = new Set(ids);
    const matching = items.filter(item => idSet.has(item.id));
    if (matching.length === 0) return;
    for (const item of matching) {
      const controller = controllers.get(item.id);
      if (controller) {
        controller.abort();
        controllers.delete(item.id);
      }
      activeOptimizationIds.delete(item.id);
      activeUploadIds.delete(item.id);
      normalizedFiles.delete(item.id);
      URL.revokeObjectURL(item.previewUrl);
    }
    setItems(items.filter(entry => !idSet.has(entry.id)));
    pump();
  }

  return {
    enqueue(ownerId: string, files: EnqueueInput[]): UploadItem[] {
      const created = files.map(entry => {
        const file = entry instanceof File ? entry : entry.file;
        const posterFile = entry instanceof File ? undefined : entry.posterFile;
        const videoProbe = entry instanceof File ? undefined : entry.videoProbe;
        const isVideo = isVideoFile(file);
        const kind: MediaKind = isVideo ? "video" : "image";
        const invalidReason = isVideo
          ? validateVideoFile(file)
          : validateImageFile(file);
        const previewUrl =
          posterFile && posterFile instanceof File
            ? URL.createObjectURL(posterFile)
            : URL.createObjectURL(file);
        return {
          id: randomId(),
          ownerId,
          kind,
          file,
          fileName: file.name,
          sizeBytes: file.size,
          previewUrl,
          status: invalidReason ? "error" : "queued",
          mediaId: null,
          error: invalidReason,
          retryable: invalidReason === null,
          posterFile,
          videoProbe
        } satisfies UploadItem;
      });
      setItems([...items, ...created]);
      pump();
      return created;
    },

    retry(id: string): void {
      retryMany([id]);
    },

    retryMany,

    retryAllFailed(): void {
      let changed = false;
      const next = items.map(item => {
        const reset = resetRetryableItem(item);
        if (reset !== item) changed = true;
        return reset;
      });
      if (!changed) return;
      setItems(next);
      pump();
    },

    remove(id: string): void {
      removeMany([id]);
    },

    removeMany,

    clear(): void {
      for (const controller of controllers.values()) {
        controller.abort();
      }
      controllers.clear();
      activeOptimizationIds.clear();
      activeUploadIds.clear();
      normalizedFiles.clear();
      for (const item of items) URL.revokeObjectURL(item.previewUrl);
      setItems([]);
      pump();
    },

    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    getSnapshot(): UploadItem[] {
      return items;
    },

    getNativeCaptureSource(): NativeCaptureSource | null {
      return nativeCaptureSource;
    },

    subscribeNativeCapture(listener: () => void): () => void {
      nativeCaptureListeners.add(listener);
      return () => nativeCaptureListeners.delete(listener);
    }
  };
}

export type UploadManager = ReturnType<typeof createUploadManager>;

export const uploadManager = createUploadManager({
  getCurrentOwnerId: getSessionUserId
});
