import { useSyncExternalStore } from "react";

import { uploadManager, type UploadItem } from "./manager";

export function useUploads(): UploadItem[] {
  return useSyncExternalStore(
    uploadManager.subscribe,
    uploadManager.getSnapshot
  );
}
