import { useSyncExternalStore } from "react";

import { uploadManager, type UploadItem } from "./queue/manager";

export function useUploads(): UploadItem[] {
  return useSyncExternalStore(
    uploadManager.subscribe,
    uploadManager.getSnapshot
  );
}
