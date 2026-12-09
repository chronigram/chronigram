import { expect, test } from "bun:test";

import type { MediaView } from "@/backend/modules/media/model";
import type { PostView } from "@/backend/modules/posts/model";

import { createUploadManager } from "./manager";
import { createPostQueue } from "./post-queue";

const OWNER_ID = "owner-a";

function imageFile(name = "photo.jpg"): File {
  return new File([new Uint8Array([1, 2, 3])], name, { type: "image/jpeg" });
}

function media(id: string): MediaView {
  return {
    id,
    path: `ab/${id}.jpg`,
    mimeType: "image/jpeg",
    sizeBytes: 3,
    width: 1,
    height: 1,
    kind: "image",
    durationMs: null,
    codec: null,
    rotation: null,
    animated: false,
    variants: null,
    placeholder: null,
    createdAt: new Date().toISOString()
  };
}

function postView(): PostView {
  return {
    id: "post-1",
    caption: "",
    createdAt: new Date().toISOString(),
    letterboxStyle: "transparent",
    mediaCount: 1,
    cover: media("cover"),
    reactions: []
  };
}

const flush = () => new Promise<void>(resolve => setTimeout(resolve, 0));

type RecordedCall = [string, string, string[]];

function setupQueue(
  upload: (file: File, ownerId: string) => Promise<MediaView>,
  createPost: (
    ownerId: string,
    caption: string,
    mediaIds: string[]
  ) => Promise<PostView>
) {
  const createPostCalls: RecordedCall[] = [];
  let invalidated = 0;
  const manager = createUploadManager({ upload });
  const queue = createPostQueue({
    manager,
    createPost: async (ownerId, caption, mediaIds) => {
      createPostCalls.push([ownerId, caption, mediaIds]);
      return createPost(ownerId, caption, mediaIds);
    },
    invalidate: async () => {
      invalidated += 1;
    }
  });
  return {
    manager,
    queue,
    createPostCalls,
    invalidatedCount: () => invalidated
  };
}

test("publishes once uploads finish, in submit order", async () => {
  const { manager, queue, createPostCalls, invalidatedCount } = setupQueue(
    file => Promise.resolve(media(`m-${file.name}`)),
    async () => postView()
  );

  queue.submitPost(OWNER_ID, "hello", [
    imageFile("a.jpg"),
    imageFile("b.jpg"),
    imageFile("c.jpg")
  ]);
  await flush();

  expect(createPostCalls).toEqual([
    [OWNER_ID, "hello", ["m-a.jpg", "m-b.jpg", "m-c.jpg"]]
  ]);
  expect(queue.getSnapshot().map(post => post.status)).toEqual(["published"]);
  expect(invalidatedCount()).toBe(1);

  manager.clear();
  await flush();
  expect(createPostCalls).toHaveLength(1);
  expect(queue.getSnapshot()).toHaveLength(0);
});

test("holds the post while uploads fail, then publishes after retries", async () => {
  let calls = 0;
  const { manager, queue, createPostCalls } = setupQueue(
    file => {
      calls += 1;
      if (file.name === "flaky.jpg" && calls === 1) {
        return Promise.reject({ value: { message: "offline" } });
      }
      return Promise.resolve(media(`m-${file.name}`));
    },
    async () => postView()
  );

  queue.submitPost(OWNER_ID, "", [imageFile("flaky.jpg"), imageFile("ok.jpg")]);
  await flush();
  expect(queue.getSnapshot()[0]?.status).toBe("blocked");
  expect(createPostCalls).toHaveLength(0);

  manager.retryAllFailed();
  await flush();
  expect(createPostCalls).toEqual([
    [OWNER_ID, "", ["m-flaky.jpg", "m-ok.jpg"]]
  ]);
  expect(queue.getSnapshot()[0]?.status).toBe("published");
});

test("removing one upload from a blocked post drops the post without publishing the rest", async () => {
  const { manager, queue, createPostCalls } = setupQueue(
    file =>
      file.name === "bad.jpg"
        ? Promise.reject({ value: { message: "nope" } })
        : Promise.resolve(media(`m-${file.name}`)),
    async () => postView()
  );

  queue.submitPost(OWNER_ID, "", [imageFile("bad.jpg"), imageFile("ok.jpg")]);
  await flush();
  expect(queue.getSnapshot()[0]?.status).toBe("blocked");

  const failed = manager
    .getSnapshot()
    .find(item => item.fileName === "bad.jpg");
  if (!failed) throw new Error("expected the failed upload to be tracked");
  manager.remove(failed.id);
  await flush();

  expect(createPostCalls).toHaveLength(0);
  expect(queue.getSnapshot()).toHaveLength(0);
  expect(manager.getSnapshot()).toHaveLength(0);
});

test("removing one upload from a waiting post drops the post and cleans up its siblings", async () => {
  let resolveSlow!: (view: MediaView) => void;
  const { manager, queue, createPostCalls } = setupQueue(
    file =>
      file.name === "slow.jpg"
        ? new Promise<MediaView>(resolve => {
            resolveSlow = resolve;
          })
        : Promise.resolve(media(`m-${file.name}`)),
    async () => postView()
  );

  queue.submitPost(OWNER_ID, "", [
    imageFile("done.jpg"),
    imageFile("slow.jpg")
  ]);
  await flush();
  expect(queue.getSnapshot()[0]?.status).toBe("waiting");

  const done = manager.getSnapshot().find(item => item.fileName === "done.jpg");
  if (!done) throw new Error("expected the done upload to be tracked");
  expect(done.status).toBe("done");

  manager.remove(done.id);
  await flush();

  expect(queue.getSnapshot()).toHaveLength(0);
  expect(manager.getSnapshot()).toHaveLength(0);
  expect(createPostCalls).toHaveLength(0);

  resolveSlow(media("m-slow.jpg"));
  await flush();

  expect(createPostCalls).toHaveLength(0);
  expect(manager.getSnapshot()).toHaveLength(0);
  expect(queue.getSnapshot()).toHaveLength(0);
});

test("discards the pending post when all uploads are removed", async () => {
  const { manager, queue, createPostCalls } = setupQueue(
    () => Promise.resolve(media("m1")),
    async () => postView()
  );

  queue.submitPost(OWNER_ID, "gone", [imageFile()]);
  manager.clear();
  await flush();

  expect(queue.getSnapshot()).toHaveLength(0);
  expect(createPostCalls).toHaveLength(0);
});

test("a failed publish surfaces its error and can be retried", async () => {
  let attempts = 0;
  const { queue } = setupQueue(
    () => Promise.resolve(media("m1")),
    async () => {
      attempts += 1;
      if (attempts === 1) throw { value: { message: "server said no" } };
      return postView();
    }
  );

  const post = queue.submitPost(OWNER_ID, "cap", [imageFile()]);
  await flush();
  expect(queue.getSnapshot()[0]).toMatchObject({
    status: "failed",
    error: "server said no"
  });

  queue.retryPublish(post.id);
  await flush();
  expect(attempts).toBe(2);
  expect(queue.getSnapshot()[0]?.status).toBe("published");
});

test("a failed publish is not re-fired by unrelated upload activity", async () => {
  let flakyAttempts = 0;
  const { queue, createPostCalls } = setupQueue(
    file => Promise.resolve(media(`m-${file.name}`)),
    async (_ownerId, caption) => {
      if (caption === "flaky") {
        flakyAttempts += 1;
        if (flakyAttempts === 1) throw { value: { message: "server said no" } };
      }
      return postView();
    }
  );

  const flaky = queue.submitPost(OWNER_ID, "flaky", [imageFile("a.jpg")]);
  await flush();
  expect(queue.getSnapshot().find(post => post.id === flaky.id)).toMatchObject({
    status: "failed",
    error: "server said no"
  });

  queue.submitPost(OWNER_ID, "fine", [imageFile("b.jpg")]);
  await flush();

  expect(createPostCalls.map(([, caption]) => caption)).toEqual([
    "flaky",
    "fine"
  ]);
  expect(queue.getSnapshot().find(post => post.id === flaky.id)?.status).toBe(
    "failed"
  );

  queue.retryPublish(flaky.id);
  await flush();
  expect(createPostCalls.map(([, caption]) => caption)).toEqual([
    "flaky",
    "fine",
    "flaky"
  ]);
  expect(queue.getSnapshot().find(post => post.id === flaky.id)?.status).toBe(
    "published"
  );
});

function gatedCreatePost() {
  let settle!: (value: Promise<PostView>) => void;
  const createPost = () =>
    new Promise<PostView>(resolve => {
      settle = value => resolve(value);
    });
  return {
    createPost: () => createPost(),
    settleWith: (view: PostView) => settle(Promise.resolve(view)),
    rejectWith: (reason: unknown) => settle(Promise.reject(reason))
  };
}

test("discard is a no-op while a publish is in flight", async () => {
  const gate = gatedCreatePost();
  const { queue, invalidatedCount } = setupQueue(
    () => Promise.resolve(media("m1")),
    () => gate.createPost()
  );

  const post = queue.submitPost(OWNER_ID, "cap", [imageFile()]);
  await flush();
  expect(queue.getSnapshot()[0]?.status).toBe("publishing");

  queue.discard(post.id);
  expect(queue.getSnapshot()).toHaveLength(1);
  expect(queue.getSnapshot()[0]?.status).toBe("publishing");

  gate.settleWith(postView());
  await flush();
  expect(queue.getSnapshot()[0]?.status).toBe("published");
  expect(invalidatedCount()).toBe(1);
});

test("uploads dismissed mid-flight keep the row until the publish settles", async () => {
  const gate = gatedCreatePost();
  const { manager, queue, createPostCalls, invalidatedCount } = setupQueue(
    () => Promise.resolve(media("m1")),
    () => gate.createPost()
  );

  queue.submitPost(OWNER_ID, "cap", [imageFile()]);
  await flush();
  expect(queue.getSnapshot()[0]?.status).toBe("publishing");

  manager.clear();
  await flush();
  expect(queue.getSnapshot()).toHaveLength(1);

  gate.settleWith(postView());
  await flush();
  expect(createPostCalls).toHaveLength(1);
  expect(invalidatedCount()).toBe(1);
  expect(queue.getSnapshot()).toHaveLength(0);
});

test("a publish that fails after its uploads were dismissed drops its row", async () => {
  const gate = gatedCreatePost();
  const { manager, queue } = setupQueue(
    () => Promise.resolve(media("m1")),
    () => gate.createPost()
  );

  queue.submitPost(OWNER_ID, "cap", [imageFile()]);
  await flush();
  manager.clear();
  await flush();

  gate.rejectWith({ value: { message: "server said no" } });
  await flush();
  expect(queue.getSnapshot()).toHaveLength(0);
});

function videoFile(name = "clip.mp4", type = "video/mp4"): File {
  return new File([new Uint8Array([1, 2, 3])], name, { type });
}

function videoMedia(id: string): MediaView {
  return {
    id,
    path: `ab/${id}.mp4`,
    mimeType: "video/mp4",
    sizeBytes: 3,
    width: 1280,
    height: 720,
    kind: "video",
    durationMs: 3000,
    codec: "avc1.64001f",
    rotation: 0,
    animated: false,
    variants: null,
    placeholder: null,
    createdAt: new Date().toISOString()
  };
}

test("stays waiting while a video is optimizing and publishes once optimization and upload finish", async () => {
  let resolveOptimize!: (result: {
    file: File;
    didOptimize: boolean;
    duration: number;
  }) => void;
  let resolveUpload!: (view: MediaView) => void;
  const createPostCalls: RecordedCall[] = [];

  const manager = createUploadManager({
    normalizeVideo: ({ onStage }) => {
      onStage?.("optimizing");
      return new Promise(resolve => {
        resolveOptimize = resolve;
      });
    },
    uploadVideo: () =>
      new Promise(resolve => {
        resolveUpload = resolve;
      }),
    capturePoster: async () => null
  });

  const queue = createPostQueue({
    manager,
    createPost: async (ownerId, caption, mediaIds) => {
      createPostCalls.push([ownerId, caption, mediaIds]);
      return postView();
    },
    invalidate: async () => {}
  });

  const post = queue.submitPost(OWNER_ID, "video caption", [
    videoFile("clip.mp4")
  ]);
  await flush();

  expect(manager.getSnapshot()[0]?.status).toBe("optimizing");
  expect(queue.getSnapshot().find(entry => entry.id === post.id)?.status).toBe(
    "waiting"
  );
  expect(createPostCalls).toHaveLength(0);

  resolveOptimize({
    file: videoFile("clip.mp4"),
    didOptimize: true,
    duration: 3
  });
  await flush();

  expect(manager.getSnapshot()[0]?.status).toBe("uploading");
  expect(queue.getSnapshot().find(entry => entry.id === post.id)?.status).toBe(
    "waiting"
  );
  expect(createPostCalls).toHaveLength(0);

  resolveUpload(videoMedia("v-clip.mp4"));
  await flush();

  expect(manager.getSnapshot()[0]?.status).toBe("done");
  expect(createPostCalls).toEqual([
    [OWNER_ID, "video caption", ["v-clip.mp4"]]
  ]);
  expect(queue.getSnapshot().find(entry => entry.id === post.id)?.status).toBe(
    "published"
  );
});

test("attaches video poster before publishing post and invalidating queries", async () => {
  const events: string[] = [];
  let resolvePosterUpload!: (view: MediaView) => void;

  const posterFile = new File(["poster"], "poster.webp", {
    type: "image/webp"
  });

  const manager = createUploadManager({
    normalizeVideo: async ({ file }) => ({
      file,
      didOptimize: false,
      duration: 3
    }),
    uploadVideo: async () => {
      events.push("uploadVideo");
      return videoMedia("v-1");
    },
    uploadPoster: () => {
      events.push("uploadPoster:start");
      return new Promise(resolve => {
        resolvePosterUpload = view => {
          events.push("uploadPoster:done");
          resolve(view);
        };
      });
    }
  });

  const queue = createPostQueue({
    manager,
    createPost: async () => {
      events.push("createPost");
      return postView();
    },
    invalidate: async () => {
      events.push("invalidate");
    }
  });

  const post = queue.submitPost(OWNER_ID, "with poster", [
    { file: videoFile("clip.mp4"), posterFile }
  ]);
  await flush();

  expect(events).toEqual(["uploadVideo", "uploadPoster:start"]);
  expect(queue.getSnapshot().find(entry => entry.id === post.id)?.status).toBe(
    "waiting"
  );

  resolvePosterUpload(videoMedia("v-1"));
  await flush();

  expect(events).toEqual([
    "uploadVideo",
    "uploadPoster:start",
    "uploadPoster:done",
    "createPost",
    "invalidate"
  ]);
  expect(queue.getSnapshot().find(entry => entry.id === post.id)?.status).toBe(
    "published"
  );
});

test("still publishes post if poster upload fails", async () => {
  const createPostCalls: RecordedCall[] = [];
  const posterFile = new File(["poster"], "poster.webp", {
    type: "image/webp"
  });

  const manager = createUploadManager({
    normalizeVideo: async ({ file }) => ({
      file,
      didOptimize: false,
      duration: 3
    }),
    uploadVideo: async () => videoMedia("v-1"),
    uploadPoster: async () => {
      throw new Error("poster upload failed");
    }
  });

  const queue = createPostQueue({
    manager,
    createPost: async (ownerId, caption, mediaIds) => {
      createPostCalls.push([ownerId, caption, mediaIds]);
      return postView();
    },
    invalidate: async () => {}
  });

  const post = queue.submitPost(OWNER_ID, "poster fails", [
    { file: videoFile("clip.mp4"), posterFile }
  ]);
  await flush();

  expect(createPostCalls).toEqual([[OWNER_ID, "poster fails", ["v-1"]]]);
  expect(queue.getSnapshot().find(entry => entry.id === post.id)?.status).toBe(
    "published"
  );
});

test("discard while optimizing and uploading aborts all owned uploads and advances the next post", async () => {
  type OptResult = { file: File; didOptimize: boolean; duration: number };
  type Gate<T> = {
    promise: Promise<T>;
    resolve: (value: T) => void;
    reject: (reason?: unknown) => void;
  };
  const makeGate = <T>(): Gate<T> => {
    let resolve!: (value: T) => void;
    let reject!: (reason?: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  };

  const optGates = new Map<string, Gate<OptResult>>();
  const optSignals = new Map<string, AbortSignal | undefined>();
  const uploadGates = new Map<string, Gate<MediaView>>();
  const uploadSignals = new Map<string, AbortSignal | undefined>();
  const createPostCalls: RecordedCall[] = [];

  const manager = createUploadManager({
    normalizeVideo: ({ file, onStage, signal }) => {
      optSignals.set(file.name, signal);
      onStage?.("optimizing");
      const gate = makeGate<OptResult>();
      optGates.set(file.name, gate);
      return gate.promise;
    },
    uploadVideo: (file, _ownerId, _onProgress, signal) => {
      uploadSignals.set(file.name, signal);
      const gate = makeGate<MediaView>();
      uploadGates.set(file.name, gate);
      return gate.promise;
    },
    capturePoster: async () => null
  });
  const queue = createPostQueue({
    manager,
    createPost: async (ownerId, caption, mediaIds) => {
      createPostCalls.push([ownerId, caption, mediaIds]);
      return postView();
    },
    invalidate: async () => {}
  });

  const first = queue.submitPost(OWNER_ID, "first", [
    videoFile("uploading.mp4"),
    videoFile("optimizing.mp4"),
    videoFile("queued.mp4")
  ]);
  expect(optGates.has("uploading.mp4")).toBe(true);

  optGates.get("uploading.mp4")?.resolve({
    file: videoFile("uploading.mp4"),
    didOptimize: true,
    duration: 3
  });
  await flush();
  expect(manager.getSnapshot().map(item => item.status)).toEqual([
    "uploading",
    "optimizing",
    "queued"
  ]);

  const second = queue.submitPost(OWNER_ID, "second", [videoFile("next.mp4")]);
  expect(optGates.has("queued.mp4")).toBe(false);
  expect(optGates.has("next.mp4")).toBe(false);

  queue.discard(first.id);

  expect(uploadSignals.get("uploading.mp4")?.aborted).toBe(true);
  expect(optSignals.get("optimizing.mp4")?.aborted).toBe(true);
  expect(optGates.has("queued.mp4")).toBe(false);
  expect(optGates.has("next.mp4")).toBe(true);
  expect(queue.getSnapshot().map(post => post.id)).toEqual([second.id]);
  expect(manager.getSnapshot().map(item => item.fileName)).toEqual([
    "next.mp4"
  ]);
  expect(createPostCalls).toHaveLength(0);

  optGates
    .get("optimizing.mp4")
    ?.reject(new DOMException("Aborted", "AbortError"));
  uploadGates
    .get("uploading.mp4")
    ?.reject(new DOMException("Aborted", "AbortError"));
  await flush();
  expect(createPostCalls).toHaveLength(0);
  expect(manager.getSnapshot().map(item => item.fileName)).toEqual([
    "next.mp4"
  ]);

  optGates.get("next.mp4")?.resolve({
    file: videoFile("next.mp4"),
    didOptimize: true,
    duration: 2
  });
  await flush();
  expect(manager.getSnapshot()[0]?.status).toBe("uploading");

  uploadGates.get("next.mp4")?.resolve(videoMedia("v-next.mp4"));
  await flush();
  await flush();

  expect(createPostCalls).toEqual([[OWNER_ID, "second", ["v-next.mp4"]]]);
  expect(queue.getSnapshot()[0]?.status).toBe("published");
});

test("discard on a post with a done upload and an optimizing video removes both without publishing", async () => {
  let resolveOpt!: (result: {
    file: File;
    didOptimize: boolean;
    duration: number;
  }) => void;
  let optSignal: AbortSignal | undefined;
  const createPostCalls: RecordedCall[] = [];

  const manager = createUploadManager({
    upload: file => Promise.resolve(media(`m-${file.name}`)),
    normalizeVideo: ({ onStage, signal }) => {
      optSignal = signal;
      onStage?.("optimizing");
      return new Promise(resolve => {
        resolveOpt = resolve;
      });
    },
    uploadVideo: async file => videoMedia(`v-${file.name}`),
    capturePoster: async () => null
  });
  const queue = createPostQueue({
    manager,
    createPost: async (ownerId, caption, mediaIds) => {
      createPostCalls.push([ownerId, caption, mediaIds]);
      return postView();
    },
    invalidate: async () => {}
  });

  const post = queue.submitPost(OWNER_ID, "mixed", [
    imageFile("done.jpg"),
    videoFile("opt.mp4")
  ]);
  await flush();

  expect(
    manager.getSnapshot().find(item => item.fileName === "done.jpg")?.status
  ).toBe("done");
  expect(
    manager.getSnapshot().find(item => item.fileName === "opt.mp4")?.status
  ).toBe("optimizing");
  expect(queue.getSnapshot()[0]?.status).toBe("waiting");

  queue.discard(post.id);

  expect(optSignal?.aborted).toBe(true);
  expect(queue.getSnapshot()).toHaveLength(0);
  expect(manager.getSnapshot()).toHaveLength(0);
  expect(createPostCalls).toHaveLength(0);

  resolveOpt({ file: videoFile("opt.mp4"), didOptimize: true, duration: 3 });
  await flush();

  expect(createPostCalls).toHaveLength(0);
  expect(manager.getSnapshot()).toHaveLength(0);
  expect(queue.getSnapshot()).toHaveLength(0);
});

test("discard on blocked, failed, and published posts clears owned uploads and leaves other posts untouched", async () => {
  let resolveControl!: (view: MediaView) => void;
  const { manager, queue, createPostCalls } = setupQueue(
    file => {
      if (file.name === "bad.jpg") {
        return Promise.reject({ value: { message: "nope" } });
      }
      if (file.name === "control.jpg") {
        return new Promise<MediaView>(resolve => {
          resolveControl = resolve;
        });
      }
      return Promise.resolve(media(`m-${file.name}`));
    },
    async (_ownerId, caption) => {
      if (caption === "failpub") {
        throw { value: { message: "server said no" } };
      }
      return postView();
    }
  );

  const blockedPost = queue.submitPost(OWNER_ID, "blocked", [
    imageFile("bad.jpg"),
    imageFile("blocked-ok.jpg")
  ]);
  await flush();
  expect(
    queue.getSnapshot().find(post => post.id === blockedPost.id)?.status
  ).toBe("blocked");

  const failedPost = queue.submitPost(OWNER_ID, "failpub", [
    imageFile("failedpub.jpg")
  ]);
  await flush();
  expect(
    queue.getSnapshot().find(post => post.id === failedPost.id)?.status
  ).toBe("failed");

  const publishedPost = queue.submitPost(OWNER_ID, "published", [
    imageFile("published.jpg")
  ]);
  await flush();
  expect(
    queue.getSnapshot().find(post => post.id === publishedPost.id)?.status
  ).toBe("published");

  const controlPost = queue.submitPost(OWNER_ID, "control", [
    imageFile("control.jpg")
  ]);
  await flush();
  expect(
    queue.getSnapshot().find(post => post.id === controlPost.id)?.status
  ).toBe("waiting");

  const byName = (name: string) =>
    manager.getSnapshot().find(item => item.fileName === name);
  expect(
    manager
      .getSnapshot()
      .map(item => item.fileName)
      .sort()
  ).toEqual([
    "bad.jpg",
    "blocked-ok.jpg",
    "control.jpg",
    "failedpub.jpg",
    "published.jpg"
  ]);
  const callsBeforeDiscards = createPostCalls.length;

  queue.discard(blockedPost.id);
  expect(byName("bad.jpg")).toBeUndefined();
  expect(byName("blocked-ok.jpg")).toBeUndefined();
  expect(byName("failedpub.jpg")).toBeDefined();
  expect(byName("published.jpg")).toBeDefined();
  expect(byName("control.jpg")).toBeDefined();

  queue.discard(failedPost.id);
  expect(byName("failedpub.jpg")).toBeUndefined();
  expect(byName("published.jpg")).toBeDefined();
  expect(byName("control.jpg")).toBeDefined();

  queue.discard(publishedPost.id);
  expect(byName("published.jpg")).toBeUndefined();
  expect(byName("control.jpg")).toBeDefined();

  await flush();
  expect(createPostCalls).toHaveLength(callsBeforeDiscards);
  expect(queue.getSnapshot().map(post => post.id)).toEqual([controlPost.id]);
  expect(manager.getSnapshot().map(item => item.fileName)).toEqual([
    "control.jpg"
  ]);

  resolveControl(media("m-control.jpg"));
  await flush();

  expect(createPostCalls.at(-1)).toEqual([
    OWNER_ID,
    "control",
    ["m-control.jpg"]
  ]);
  expect(queue.getSnapshot()[0]?.status).toBe("published");
});

test("retryUploads retries only that blocked post's retryable uploads and publishes on success", async () => {
  const attempts = new Map<string, number>();
  const { manager, queue, createPostCalls } = setupQueue(
    file => {
      const count = (attempts.get(file.name) ?? 0) + 1;
      attempts.set(file.name, count);
      if (file.name === "flaky-a.jpg" && count > 1) {
        return Promise.resolve(media("m-flaky-a.jpg"));
      }
      if (file.name.startsWith("flaky")) {
        return Promise.reject({ value: { message: "offline" } });
      }
      return Promise.resolve(media(`m-${file.name}`));
    },
    async () => postView()
  );

  const postA = queue.submitPost(OWNER_ID, "a", [
    imageFile("flaky-a.jpg"),
    imageFile("ok-a.jpg")
  ]);
  await flush();
  const postB = queue.submitPost(OWNER_ID, "b", [
    imageFile("flaky-b.jpg"),
    imageFile("ok-b.jpg"),
    new File([new Uint8Array([1, 2, 3])], "bad-b.heic", {
      type: "image/heic"
    })
  ]);
  await flush();

  expect(queue.getSnapshot().find(post => post.id === postA.id)?.status).toBe(
    "blocked"
  );
  expect(queue.getSnapshot().find(post => post.id === postB.id)?.status).toBe(
    "blocked"
  );

  queue.retryUploads(postA.id);
  expect(queue.getSnapshot().find(post => post.id === postA.id)?.status).toBe(
    "waiting"
  );
  expect(queue.getSnapshot().find(post => post.id === postB.id)?.status).toBe(
    "blocked"
  );

  await flush();
  await flush();

  expect(attempts.get("flaky-a.jpg")).toBe(2);
  expect(attempts.get("flaky-b.jpg")).toBe(1);
  expect(attempts.get("ok-a.jpg")).toBe(1);
  expect(createPostCalls).toEqual([
    [OWNER_ID, "a", ["m-flaky-a.jpg", "m-ok-a.jpg"]]
  ]);
  expect(queue.getSnapshot().find(post => post.id === postA.id)?.status).toBe(
    "published"
  );
  expect(queue.getSnapshot().find(post => post.id === postB.id)?.status).toBe(
    "blocked"
  );

  queue.retryUploads(postA.id);
  queue.retryUploads("missing-id");
  await flush();
  expect(attempts.get("flaky-a.jpg")).toBe(2);
  expect(createPostCalls).toHaveLength(1);

  queue.retryUploads(postB.id);
  await flush();

  expect(attempts.get("flaky-b.jpg")).toBe(2);
  expect(
    manager.getSnapshot().find(item => item.fileName === "bad-b.heic")
  ).toMatchObject({ status: "error", retryable: false });
  expect(queue.getSnapshot().find(post => post.id === postB.id)?.status).toBe(
    "blocked"
  );
  expect(createPostCalls).toHaveLength(1);
});

test("retryPublish does not publish a partial post after an upload was removed", async () => {
  let attempts = 0;
  const { manager, queue, createPostCalls } = setupQueue(
    file => Promise.resolve(media(`m-${file.name}`)),
    async () => {
      attempts += 1;
      throw { value: { message: "server said no" } };
    }
  );

  const post = queue.submitPost(OWNER_ID, "cap", [
    imageFile("a.jpg"),
    imageFile("b.jpg")
  ]);
  await flush();
  expect(queue.getSnapshot()[0]?.status).toBe("failed");

  const [first] = manager.getSnapshot();
  if (!first) throw new Error("expected the uploads to be tracked");
  manager.remove(first.id);
  await flush();
  expect(queue.getSnapshot()[0]?.status).toBe("failed");
  expect(manager.getSnapshot()).toHaveLength(1);

  queue.retryPublish(post.id);
  await flush();

  expect(attempts).toBe(1);
  expect(createPostCalls).toHaveLength(1);
  expect(queue.getSnapshot()[0]?.status).toBe("failed");
});
