import type { MediaView } from "@/backend/modules/media/model";
import { getSessionUserId } from "@/frontend/api/auth";
import { api } from "@/frontend/api/eden";
import { apiErrorMessage } from "@/frontend/lib/api-error";
import { randomId } from "@/frontend/lib/random";
import { ErrorCode } from "@/shared/errors";
import {
  ACCEPTED_IMAGE_TYPES,
  ACCEPTED_VIDEO_TYPES,
  MAX_IMAGE_SIZE_BYTES,
  MAX_VIDEO_SIZE_BYTES,
  VIDEO_FILE_MESSAGE,
  VIDEO_PAYLOAD_TOO_LARGE_MESSAGE,
  type MediaKind
} from "@/shared/media";

import { MAX_CONCURRENT } from "./constants";
import { captureVideoPoster, type VideoPosterResult } from "./poster";

const VIDEO_UPLOAD_PATH = "/api/media/video";

type UploadStatus = "queued" | "uploading" | "done" | "error";

export type EnqueueInput =
  | File
  | {
      file: File;
      posterFile?: File | null;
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
  posterFile?: File | null;
}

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

export function isVideoFile(file: File): boolean {
  const name = file.name.toLowerCase();
  return (
    (ACCEPTED_VIDEO_TYPES as readonly string[]).includes(file.type) ||
    name.endsWith(".mp4") ||
    name.endsWith(".mov")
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
  onProgress?: (progress: number) => void
) => Promise<MediaView>;
type UploadPosterFn = (mediaId: string, posterFile: File) => Promise<MediaView>;
type CapturePosterFn = (file: File) => Promise<VideoPosterResult | File | null>;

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
  onProgress?: (progress: number) => void
): Promise<MediaView> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", VIDEO_UPLOAD_PATH);
    xhr.withCredentials = true;

    const contentType = file.type || "application/octet-stream";
    xhr.setRequestHeader("content-type", contentType);

    if (xhr.upload && onProgress) {
      xhr.upload.onprogress = event => {
        if (event.lengthComputable && event.total > 0) {
          onProgress(event.loaded / event.total);
        }
      };
    }

    xhr.onload = () => {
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
      reject(new Error("Network upload failed"));
    };

    xhr.onabort = () => {
      reject(new Error("Upload aborted"));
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

// The module singleton keeps uploads running across route unmounts. Injectable
// dependencies let tests drive the queue and current identity without a server.
export function createUploadManager({
  upload = uploadViaApi,
  uploadVideo = uploadVideoViaXhr,
  uploadPoster = uploadPosterViaApi,
  capturePoster = captureVideoPoster,
  getCurrentOwnerId
}: {
  upload?: UploadFn;
  uploadVideo?: UploadVideoFn;
  uploadPoster?: UploadPosterFn;
  capturePoster?: CapturePosterFn;
  getCurrentOwnerId?: () => string | null | undefined;
} = {}) {
  let items: UploadItem[] = [];
  const listeners = new Set<() => void>();
  let active = 0;

  function setItems(next: UploadItem[]): void {
    items = next;
    for (const listener of listeners) listener();
  }

  function update(id: string, fn: (item: UploadItem) => UploadItem): void {
    const index = items.findIndex(entry => entry.id === id);
    const current = index === -1 ? undefined : items[index];
    if (!current) return;
    const next = [...items];
    next[index] = fn(current);
    setItems(next);
  }

  function pump(): void {
    for (const item of items) {
      if (active >= MAX_CONCURRENT) return;
      if (item.status !== "queued") continue;
      start(item);
    }
  }

  function start(item: UploadItem): void {
    const ownerId = getCurrentOwnerId?.();
    if (ownerId !== undefined && ownerId !== item.ownerId) {
      update(item.id, it => ({
        ...it,
        status: "error",
        error: "Not uploaded. Your session changed",
        retryable: false
      }));
      return;
    }

    active += 1;
    update(item.id, it => ({
      ...it,
      status: "uploading",
      progress: it.kind === "video" ? 0 : undefined
    }));

    if (item.kind === "video") {
      const posterPromise: Promise<File | null> =
        item.posterFile !== undefined
          ? Promise.resolve(item.posterFile)
          : capturePoster(item.file)
              .then(res =>
                res && typeof res === "object" && "poster" in res
                  ? res.poster
                  : (res as File | null)
              )
              .catch(err => {
                console.warn("Poster capture failed:", err);
                return null;
              });

      uploadVideo(item.file, item.ownerId, progress => {
        update(item.id, it => ({ ...it, progress }));
      }).then(
        async media => {
          active -= 1;
          update(item.id, it => ({
            ...it,
            status: "done",
            mediaId: media.id,
            progress: 1
          }));
          pump();

          try {
            const posterFile = await posterPromise;
            if (posterFile) {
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
          }
        },
        err => {
          active -= 1;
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
      return;
    }

    upload(item.file, item.ownerId).then(
      media => {
        active -= 1;
        update(item.id, it => ({
          ...it,
          status: "done",
          mediaId: media.id
        }));
        pump();
      },
      err => {
        active -= 1;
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

  return {
    enqueue(ownerId: string, files: EnqueueInput[]): UploadItem[] {
      const created = files.map(entry => {
        const file = entry instanceof File ? entry : entry.file;
        const posterFile = entry instanceof File ? undefined : entry.posterFile;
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
          posterFile
        } satisfies UploadItem;
      });
      setItems([...items, ...created]);
      pump();
      return created;
    },

    retry(id: string): void {
      update(id, item =>
        item.status === "error" && item.retryable
          ? { ...item, status: "queued", error: null }
          : item
      );
      pump();
    },

    retryAllFailed(): void {
      if (!items.some(item => item.status === "error" && item.retryable)) {
        return;
      }
      setItems(
        items.map(item =>
          item.status === "error" && item.retryable
            ? { ...item, status: "queued", error: null }
            : item
        )
      );
      pump();
    },

    remove(id: string): void {
      const item = items.find(entry => entry.id === id);
      if (!item) return;
      URL.revokeObjectURL(item.previewUrl);
      setItems(items.filter(entry => entry.id !== id));
    },

    clear(): void {
      for (const item of items) URL.revokeObjectURL(item.previewUrl);
      setItems([]);
    },

    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    getSnapshot(): UploadItem[] {
      return items;
    }
  };
}

export type UploadManager = ReturnType<typeof createUploadManager>;

export const uploadManager = createUploadManager({
  getCurrentOwnerId: getSessionUserId
});
