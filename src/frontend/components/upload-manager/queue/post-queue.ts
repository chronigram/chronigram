import type { PostView } from "@/backend/modules/posts/model";
import { api } from "@/frontend/api/eden";
import { queryClient } from "@/frontend/api/query-client";
import { apiErrorMessage } from "@/frontend/lib/api-error";
import { randomId } from "@/frontend/lib/random";

import {
  uploadManager,
  type EnqueueInput,
  type UploadItem,
  type UploadManager
} from "./manager";

export type PendingPostStatus =
  | "waiting"
  | "publishing"
  | "published"
  | "blocked"
  | "failed";

export interface PendingPost {
  id: string;
  caption: string;
  ownerId: string;
  uploadItemIds: string[];
  status: PendingPostStatus;
  error: string | null;
}

type CreatePostFn = (
  ownerId: string,
  caption: string,
  mediaIds: string[]
) => Promise<PostView>;

async function createPostViaApi(
  ownerId: string,
  caption: string,
  mediaIds: string[]
): Promise<PostView> {
  const { data, error } = await api.posts.post({ caption, mediaIds });
  if (error) throw error;
  return data;
}

async function invalidatePostsQueries(): Promise<void> {
  await queryClient.invalidateQueries({ queryKey: ["posts"] });
}

export function createPostQueue({
  manager = uploadManager,
  createPost = createPostViaApi,
  invalidate = invalidatePostsQueries
}: {
  manager?: UploadManager;
  createPost?: CreatePostFn;
  invalidate?: () => void | Promise<void>;
} = {}) {
  let pendingPosts: PendingPost[] = [];
  const listeners = new Set<() => void>();

  function emit(): void {
    for (const listener of listeners) listener();
  }

  function trackedItems(post: PendingPost): UploadItem[] {
    const snapshot = manager.getSnapshot();
    return post.uploadItemIds
      .map(id => snapshot.find(item => item.id === id))
      .filter((item): item is UploadItem => item !== undefined);
  }

  function updatePost(id: string, patch: Partial<PendingPost>): void {
    if (!pendingPosts.some(post => post.id === id)) return;
    pendingPosts = pendingPosts.map(post =>
      post.id === id ? { ...post, ...patch } : post
    );
    emit();
  }

  function dropPost(id: string): void {
    if (!pendingPosts.some(entry => entry.id === id)) return;
    pendingPosts = pendingPosts.filter(entry => entry.id !== id);
    emit();
  }

  function publish(post: PendingPost, items: UploadItem[]): void {
    updatePost(post.id, { status: "publishing", error: null });
    const mediaIds = items.flatMap(item =>
      item.mediaId ? [item.mediaId] : []
    );

    createPost(post.ownerId, post.caption, mediaIds).then(
      () => {
        updatePost(post.id, { status: "published" });
        void invalidate();
        if (trackedItems(post).length === 0) dropPost(post.id);
      },
      err => {
        updatePost(post.id, {
          status: "failed",
          error: apiErrorMessage(err, "Upload failed")
        });
        if (trackedItems(post).length === 0) dropPost(post.id);
      }
    );
  }

  function evaluate(): void {
    for (const snapshotPost of [...pendingPosts]) {
      const post = pendingPosts.find(entry => entry.id === snapshotPost.id);
      if (!post) continue;
      const items = trackedItems(post);

      // Every upload was removed; nothing left to publish or show. This also
      // clears published rows when their uploads are dismissed. A publishing
      // row can't drop: the request has no cancel, so it waits to settle.
      if (items.length === 0) {
        if (post.status !== "publishing") dropPost(post.id);
        continue;
      }

      // A failed publish recovers only through retryPublish: unrelated
      // manager events must not re-fire it.
      if (
        post.status === "publishing" ||
        post.status === "published" ||
        post.status === "failed"
      )
        continue;

      if (items.length < post.uploadItemIds.length) {
        dropPost(post.id);
        manager.removeMany(items.map(item => item.id));
        continue;
      }

      if (
        items.some(
          item =>
            item.status === "queued" ||
            item.status === "optimizing" ||
            item.status === "uploading"
        )
      ) {
        if (post.status === "blocked") {
          updatePost(post.id, { status: "waiting", error: null });
        }
        continue;
      }

      if (items.some(item => item.status === "error")) {
        if (post.status !== "blocked") {
          updatePost(post.id, { status: "blocked", error: null });
        }
        continue;
      }

      publish(post, items);
    }
  }

  manager.subscribe(() => evaluate());

  return {
    submitPost(
      ownerId: string,
      caption: string,
      files: EnqueueInput[]
    ): PendingPost {
      const created = manager.enqueue(ownerId, files);
      const post: PendingPost = {
        id: randomId(),
        caption,
        ownerId,
        uploadItemIds: created.map(item => item.id),
        status: "waiting",
        error: null
      };
      pendingPosts = [...pendingPosts, post];
      emit();
      evaluate();
      return post;
    },

    retryPublish(id: string): void {
      const post = pendingPosts.find(entry => entry.id === id);
      if (!post || post.status !== "failed") return;
      const items = trackedItems(post);
      if (
        items.length === 0 ||
        items.length !== post.uploadItemIds.length ||
        !items.every(item => item.status === "done")
      ) {
        return;
      }
      publish(post, items);
    },

    retryUploads(id: string): void {
      const post = pendingPosts.find(entry => entry.id === id);
      if (!post || post.status !== "blocked") return;
      manager.retryMany(post.uploadItemIds);
    },

    discard(id: string): void {
      const post = pendingPosts.find(entry => entry.id === id);
      if (!post || post.status === "publishing") return;
      dropPost(id);
      manager.removeMany(post.uploadItemIds);
    },

    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    getSnapshot(): PendingPost[] {
      return pendingPosts;
    }
  };
}

export type PostQueue = ReturnType<typeof createPostQueue>;

export const postQueue = createPostQueue();
