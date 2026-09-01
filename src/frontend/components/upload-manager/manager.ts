import type { MediaView } from "@/backend/modules/media/model";
import { getSessionUserId } from "@/frontend/api/auth";
import { api } from "@/frontend/api/eden";
import { ErrorCode } from "@/shared/errors";
import { ACCEPTED_IMAGE_TYPES, MAX_IMAGE_SIZE_BYTES } from "@/shared/media";

import { MAX_CONCURRENT } from "./constants";

export type UploadStatus = "queued" | "uploading" | "done" | "error";

export interface UploadItem {
  id: string;
  ownerId: string;
  file: File;
  fileName: string;
  sizeBytes: number;
  previewUrl: string;
  status: UploadStatus;
  mediaId: string | null;
  error: string | null;
  retryable: boolean;
}

export function validateImageFile(file: File): string | null {
  if (!(ACCEPTED_IMAGE_TYPES as readonly string[]).includes(file.type)) {
    return "Unsupported image format — use a JPEG, PNG, WebP, or AVIF.";
  }
  if (file.size > MAX_IMAGE_SIZE_BYTES) {
    const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
    return `Too large (${sizeMb} MB) — must be ${
      MAX_IMAGE_SIZE_BYTES / (1024 * 1024)
    } MB or smaller`;
  }
  return null;
}

type UploadFn = (file: File, ownerId: string) => Promise<MediaView>;

async function uploadViaApi(file: File, ownerId: string): Promise<MediaView> {
  const { data, error } = await api.media.post({
    file,
    expectedUploaderId: ownerId
  });
  if (error) throw error;
  return data;
}

export function toUploadErrorMessage(err: unknown): string {
  if (err != null && typeof err === "object") {
    const envelope = err as {
      message?: unknown;
      value?: { message?: unknown; violations?: { message: string }[] };
    };
    const violation = envelope.value?.violations?.[0]?.message;
    if (typeof violation === "string") return violation;
    for (const message of [envelope.value?.message, envelope.message]) {
      if (typeof message === "string" && message.length > 0) return message;
    }
  }
  if (err instanceof Error && err.message) return err.message;
  return "Upload failed";
}

export function isUploadOwnerMismatch(err: unknown): boolean {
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
  getCurrentOwnerId
}: {
  upload?: UploadFn;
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
        error: "Not uploaded — your session changed",
        retryable: false
      }));
      return;
    }

    active += 1;
    update(item.id, it => ({ ...it, status: "uploading" }));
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
          error: toUploadErrorMessage(err),
          retryable: !ownerMismatch
        }));
        pump();
      }
    );
  }

  return {
    enqueue(ownerId: string, files: File[]): UploadItem[] {
      const created = files.map(file => {
        const invalidReason = validateImageFile(file);
        return {
          id: crypto.randomUUID(),
          ownerId,
          file,
          fileName: file.name,
          sizeBytes: file.size,
          previewUrl: URL.createObjectURL(file),
          status: invalidReason ? "error" : "queued",
          mediaId: null,
          error: invalidReason,
          retryable: invalidReason === null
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
