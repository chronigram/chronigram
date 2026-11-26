import { useSyncExternalStore } from "react";

import { postQueue, type PendingPost } from "./queue/post-queue";

export function usePendingPosts(): PendingPost[] {
  return useSyncExternalStore(postQueue.subscribe, postQueue.getSnapshot);
}
