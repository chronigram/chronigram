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

test("removing a failed upload publishes the rest", async () => {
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

  expect(createPostCalls).toEqual([[OWNER_ID, "", ["m-ok.jpg"]]]);
  expect(queue.getSnapshot()[0]?.status).toBe("published");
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
