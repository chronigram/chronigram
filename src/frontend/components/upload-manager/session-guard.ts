import {
  subscribeSessionUserId,
  type SessionUserId
} from "@/frontend/api/auth";

import { uploadManager } from "./manager";

type Subscribe = (listener: (userId: SessionUserId) => void) => () => void;

export function createUploadSessionGuard({
  subscribe,
  clearUploads
}: {
  subscribe: Subscribe;
  clearUploads: () => void;
}): () => void {
  let started = false;
  let previousUserId: SessionUserId;

  return () => {
    if (started) return;
    started = true;
    subscribe(userId => {
      if (typeof previousUserId === "string" && userId !== previousUserId) {
        clearUploads();
      }
      previousUserId = userId;
    });
  };
}

const startProductionGuard = createUploadSessionGuard({
  subscribe: subscribeSessionUserId,
  clearUploads: () => uploadManager.clear()
});

export function startUploadSessionGuard() {
  startProductionGuard();
}
