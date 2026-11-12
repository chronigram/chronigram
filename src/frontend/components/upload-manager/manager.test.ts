import { expect, test } from "bun:test";

import type { MediaView } from "@/backend/modules/media/model";
import { NetworkError, NETWORK_ERROR_MESSAGE } from "@/frontend/lib/api-error";
import {
  MAX_IMAGE_SIZE_BYTES,
  MAX_VIDEO_SIZE_BYTES,
  VIDEO_FILE_MESSAGE,
  VIDEO_PAYLOAD_TOO_LARGE_MESSAGE
} from "@/shared/media";

import {
  createUploadManager,
  isVideoFile,
  validateImageFile,
  validateVideoFile
} from "./manager";

const OWNER_ID = "owner-a";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function imageFile(name = "photo.jpg", type = "image/jpeg"): File {
  return new File([new Uint8Array([1, 2, 3])], name, { type });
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

// Lets queued .then handlers run before assertions.
const flush = () => new Promise<void>(resolve => setTimeout(resolve, 0));

function neverResolvingUpload(): () => Promise<MediaView> {
  return () => new Promise(() => {});
}

test("enqueue uploads each file and records the media id", async () => {
  const receivedOwners: string[] = [];
  const manager = createUploadManager({
    upload: (file, ownerId) => {
      receivedOwners.push(ownerId);
      return Promise.resolve(media(`id-${file.name}`));
    }
  });

  manager.enqueue(OWNER_ID, [imageFile("a.jpg"), imageFile("b.jpg")]);
  await flush();

  const items = manager.getSnapshot();
  expect(items.map(item => item.status)).toEqual(["done", "done"]);
  expect(items.map(item => item.mediaId)).toEqual(["id-a.jpg", "id-b.jpg"]);
  expect(items.map(item => item.ownerId)).toEqual([OWNER_ID, OWNER_ID]);
  expect(receivedOwners).toEqual([OWNER_ID, OWNER_ID]);

  manager.clear();
  expect(manager.getSnapshot().length).toBe(0);
});

test("clear dismisses an all-failed batch", async () => {
  const manager = createUploadManager({
    upload: () => Promise.reject({ value: { message: "nope" } })
  });
  manager.enqueue(OWNER_ID, [imageFile("a.jpg"), imageFile("b.jpg")]);
  await flush();
  expect(manager.getSnapshot().every(item => item.status === "error")).toBe(
    true
  );

  manager.clear();
  expect(manager.getSnapshot().length).toBe(0);
});

test("retrying a locally-invalid file makes no request and stays failed", () => {
  let calls = 0;
  const manager = createUploadManager({
    upload: () => {
      calls += 1;
      return Promise.resolve(media("m1"));
    }
  });

  const [invalid] = manager.enqueue(OWNER_ID, [
    imageFile("bad.heic", "image/heic")
  ]);
  if (!invalid) throw new Error("expected the upload to be tracked");

  manager.retry(invalid.id);
  expect(calls).toBe(0);
  expect(manager.getSnapshot()[0]).toMatchObject({
    status: "error",
    retryable: false
  });
});

test("retryAllFailed skips local failures and retries network failures", async () => {
  let calls = 0;
  const manager = createUploadManager({
    upload: file => {
      calls += 1;
      if (file.name === "flaky.jpg") {
        return calls === 1
          ? Promise.reject({ value: { message: "offline" } })
          : Promise.resolve(media("m1"));
      }
      return Promise.resolve(media("m2"));
    }
  });

  manager.enqueue(OWNER_ID, [
    imageFile("flaky.jpg"),
    imageFile("bad.heic", "image/heic")
  ]);
  await flush();
  expect(calls).toBe(1);

  manager.retryAllFailed();
  await flush();
  expect(calls).toBe(2);

  const items = manager.getSnapshot();
  expect(items.find(item => item.fileName === "flaky.jpg")).toMatchObject({
    status: "done",
    mediaId: "m1"
  });
  expect(items.find(item => item.fileName === "bad.heic")).toMatchObject({
    status: "error",
    retryable: false
  });
});

test("an owner flip prevents queued files from being sent", async () => {
  let currentOwnerId = OWNER_ID;
  const gates: Array<ReturnType<typeof deferred<MediaView>>> = [];
  const calls: Array<{ file: File; ownerId: string }> = [];
  const manager = createUploadManager({
    getCurrentOwnerId: () => currentOwnerId,
    upload: (file, ownerId) => {
      calls.push({ file, ownerId });
      const gate = deferred<MediaView>();
      gates.push(gate);
      return gate.promise;
    }
  });

  manager.enqueue(OWNER_ID, [
    imageFile("1.jpg"),
    imageFile("2.jpg"),
    imageFile("3.jpg")
  ]);
  expect(calls).toHaveLength(2);

  currentOwnerId = "owner-b";
  gates[0]?.resolve(media("m1"));
  await flush();

  expect(calls).toHaveLength(2);
  expect(calls.every(call => call.ownerId === OWNER_ID)).toBe(true);
  expect(manager.getSnapshot()[2]).toMatchObject({
    ownerId: OWNER_ID,
    status: "error",
    error: "Not uploaded. Your session changed",
    retryable: false
  });
});

test("server owner mismatches are terminal and skipped by retries", async () => {
  let calls = 0;
  const manager = createUploadManager({
    upload: () => {
      calls += 1;
      return Promise.reject({
        value: {
          code: "upload_owner_mismatch",
          message: "Not uploaded. Your session changed"
        }
      });
    }
  });

  const [item] = manager.enqueue(OWNER_ID, [imageFile()]);
  await flush();
  if (!item) throw new Error("expected the upload to be tracked");

  expect(manager.getSnapshot()[0]).toMatchObject({
    status: "error",
    retryable: false
  });
  manager.retry(item.id);
  manager.retryAllFailed();
  expect(calls).toBe(1);
});

test("runs at most two uploads concurrently", async () => {
  const gates: Array<ReturnType<typeof deferred<MediaView>>> = [];
  let inFlight = 0;
  let maxInFlight = 0;
  const manager = createUploadManager({
    upload: () => {
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      const gate = deferred<MediaView>();
      gates.push(gate);
      return gate.promise.finally(() => {
        inFlight -= 1;
      });
    }
  });

  manager.enqueue(OWNER_ID, [
    imageFile("1.jpg"),
    imageFile("2.jpg"),
    imageFile("3.jpg"),
    imageFile("4.jpg")
  ]);

  expect(gates.length).toBe(2);
  expect(
    manager.getSnapshot().filter(item => item.status === "uploading").length
  ).toBe(2);

  const first = gates[0];
  if (!first) throw new Error("expected the first upload to have started");
  first.resolve(media("m1"));
  await flush();
  expect(gates.length).toBe(3);

  // Settling an upload lets the queue start the next one, so keep draining
  // until no new gate appears.
  while (gates.length > 0) {
    const pending = gates.splice(0, gates.length);
    for (const gate of pending) gate.resolve(media("bulk"));
    await flush();
  }

  const items = manager.getSnapshot();
  expect(items.map(item => item.status)).toEqual([
    "done",
    "done",
    "done",
    "done"
  ]);
  expect(items.map(item => item.mediaId)).toContain("m1");
  expect(maxInFlight).toBeLessThanOrEqual(2);
});

test("failed upload becomes an error and retry succeeds", async () => {
  let calls = 0;
  const manager = createUploadManager({
    upload: () => {
      calls += 1;
      if (calls === 1) {
        return Promise.reject({ value: { message: "Unsupported file" } });
      }
      return Promise.resolve(media("m1"));
    }
  });

  manager.enqueue(OWNER_ID, [imageFile()]);
  await flush();

  const [failed] = manager.getSnapshot();
  if (!failed) throw new Error("expected the upload to be tracked");
  expect(failed.status).toBe("error");
  expect(failed.error).toBe("Unsupported file");

  manager.retry(failed.id);
  await flush();

  expect(manager.getSnapshot()[0]).toMatchObject({
    status: "done",
    mediaId: "m1",
    error: null
  });
});

test("network-level failures show a friendly message and stay retryable", async () => {
  const edenWrapped = Object.assign(new Error(NETWORK_ERROR_MESSAGE), {
    status: 503,
    value: new NetworkError(new TypeError("Failed to fetch"))
  });

  for (const rejection of [
    new NetworkError(new TypeError("Failed to fetch")),
    edenWrapped
  ]) {
    const manager = createUploadManager({
      upload: () => Promise.reject(rejection)
    });
    manager.enqueue(OWNER_ID, [imageFile()]);
    await flush();

    expect(manager.getSnapshot()[0]).toMatchObject({
      status: "error",
      error: NETWORK_ERROR_MESSAGE,
      retryable: true
    });
  }
});

test("a genuine 503 response still surfaces the server message", async () => {
  const manager = createUploadManager({
    upload: () =>
      Promise.reject(
        Object.assign(new Error("Service unavailable"), {
          status: 503,
          value: { code: "internal", message: "Service unavailable" }
        })
      )
  });

  manager.enqueue(OWNER_ID, [imageFile()]);
  await flush();

  expect(manager.getSnapshot()[0]?.error).toBe("Service unavailable");
});

test("invalid files error immediately without a request", () => {
  let calls = 0;
  const manager = createUploadManager({
    upload: () => {
      calls += 1;
      return Promise.resolve(media("m1"));
    }
  });

  manager.enqueue(OWNER_ID, [
    imageFile("photo.heic", "image/heic"),
    new File([new Uint8Array(MAX_IMAGE_SIZE_BYTES + 1)], "big.png", {
      type: "image/png"
    })
  ]);

  expect(calls).toBe(0);
  expect(manager.getSnapshot().every(item => item.status === "error")).toBe(
    true
  );
});

test("validateImageFile accepts supported types and rejects the rest", () => {
  expect(validateImageFile(imageFile("a.webp", "image/webp"))).toBeNull();
  expect(validateImageFile(imageFile("b.avif", "image/avif"))).toBeNull();
  expect(validateImageFile(imageFile("d.gif", "image/gif"))).toBeNull();
  expect(validateImageFile(imageFile("c.heic", "image/heic"))).toBe(
    "Unsupported image format. Use a JPEG, PNG, GIF, WebP, or AVIF."
  );

  const oversize = new File([new Uint8Array(30 * 1024 * 1024)], "big.png", {
    type: "image/png"
  });
  expect(validateImageFile(oversize)).toBe(
    "Too large (30.0 MB). Must be 25 MB or smaller"
  );
});

test("remove drops the item even while it is uploading", () => {
  const manager = createUploadManager({ upload: neverResolvingUpload() });

  const [item] = manager.enqueue(OWNER_ID, [imageFile("stuck.jpg")]);
  if (!item) throw new Error("expected the upload to be tracked");
  expect(manager.getSnapshot().length).toBe(1);

  manager.remove(item.id);
  expect(manager.getSnapshot().length).toBe(0);
});

test("snapshot identity is stable until state changes", () => {
  const manager = createUploadManager({ upload: neverResolvingUpload() });
  const before = manager.getSnapshot();

  let emissions = 0;
  const unsubscribe = manager.subscribe(() => {
    emissions += 1;
  });

  manager.retry("missing-id");
  manager.retryAllFailed();
  expect(manager.getSnapshot()).toBe(before);
  expect(emissions).toBe(0);

  // An invalid file is added as an immediate error, so enqueue emits exactly
  // once (a valid file would also emit for its queued → uploading transition).
  manager.enqueue(OWNER_ID, [imageFile("bad.heic", "image/heic")]);
  expect(emissions).toBe(1);
  expect(manager.getSnapshot()).not.toBe(before);

  unsubscribe();
  manager.enqueue(OWNER_ID, [imageFile("worse.heic", "image/heic")]);
  expect(emissions).toBe(1);
});

function videoFile(name = "video.mp4", type = "video/mp4", size = 1000): File {
  return new File([new Uint8Array(size)], name, { type });
}

function videoMedia(id: string): MediaView {
  return {
    id,
    path: `ab/${id}.mp4`,
    mimeType: "video/mp4",
    sizeBytes: 1000,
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

test("isVideoFile and validateVideoFile accept valid videos and reject invalid ones", () => {
  expect(isVideoFile(videoFile("test.mp4", "video/mp4"))).toBe(true);
  expect(isVideoFile(videoFile("test.mov", "video/quicktime"))).toBe(true);
  expect(isVideoFile(videoFile("test.mp4", "application/octet-stream"))).toBe(
    true
  );
  expect(isVideoFile(videoFile("test.mov", ""))).toBe(true);
  expect(isVideoFile(imageFile("test.jpg", "image/jpeg"))).toBe(false);

  expect(validateVideoFile(videoFile("test.mp4", "video/mp4"))).toBeNull();
  expect(
    validateVideoFile(videoFile("test.mov", "video/quicktime"))
  ).toBeNull();

  expect(
    validateVideoFile(
      new File([new Uint8Array(10)], "bad.mkv", { type: "video/x-matroska" })
    )
  ).toBe(VIDEO_FILE_MESSAGE);

  const oversize = new File([new Uint8Array(10)], "big.mp4", {
    type: "video/mp4"
  });
  Object.defineProperty(oversize, "size", { value: MAX_VIDEO_SIZE_BYTES + 1 });
  expect(validateVideoFile(oversize)).toBe(VIDEO_PAYLOAD_TOO_LARGE_MESSAGE);
});

test("enqueue sets kind appropriately for video and image files", () => {
  const manager = createUploadManager({
    upload: neverResolvingUpload(),
    uploadVideo: () => new Promise(() => {})
  });

  const [vItem, imgItem] = manager.enqueue(OWNER_ID, [
    videoFile("clip.mp4"),
    imageFile("photo.jpg")
  ]);

  expect(vItem?.kind).toBe("video");
  expect(imgItem?.kind).toBe("image");
});

test("video upload flow reports progress and becomes attachable on upload success", async () => {
  let videoUploaded = false;
  let observedProgress = 0;
  let posterCaptured = false;
  let posterUploaded = false;

  const posterBlobFile = new File(["poster"], "clip.webp", {
    type: "image/webp"
  });

  const manager = createUploadManager({
    uploadVideo: async (file, ownerId, onProgress) => {
      videoUploaded = true;
      observedProgress = 0.5;
      onProgress?.(0.5);
      observedProgress = 1.0;
      onProgress?.(1.0);
      return videoMedia(`v-${file.name}`);
    },
    capturePoster: async () => {
      posterCaptured = true;
      return posterBlobFile;
    },
    uploadPoster: async (mediaId, posterFile) => {
      posterUploaded = true;
      expect(mediaId).toBe("v-clip.mp4");
      expect(posterFile).toBe(posterBlobFile);
      return videoMedia(mediaId);
    }
  });

  const [item] = manager.enqueue(OWNER_ID, [videoFile("clip.mp4")]);
  if (!item) throw new Error("expected video item");

  await flush();
  await flush();

  expect(videoUploaded).toBe(true);
  expect(observedProgress).toBe(1.0);
  expect(posterCaptured).toBe(true);
  expect(posterUploaded).toBe(true);

  const snapshot = manager.getSnapshot();
  const uploadedItem = snapshot.find(it => it.id === item.id);
  expect(uploadedItem?.status).toBe("done");
  expect(uploadedItem?.mediaId).toBe("v-clip.mp4");
  expect(uploadedItem?.progress).toBe(1);
});

test("video enqueued with pre-captured poster uses it and skips capturePoster", async () => {
  let captureCalled = false;
  let uploadedPosterFile: File | null = null;

  const posterBlobFile = new File(["pre-captured"], "poster.webp", {
    type: "image/webp"
  });

  const manager = createUploadManager({
    uploadVideo: async file => videoMedia(`v-${file.name}`),
    capturePoster: async () => {
      captureCalled = true;
      return new File(["unexpected"], "unexpected.webp", {
        type: "image/webp"
      });
    },
    uploadPoster: async (mediaId, posterFile) => {
      uploadedPosterFile = posterFile;
      return videoMedia(mediaId);
    }
  });

  const [item] = manager.enqueue(OWNER_ID, [
    { file: videoFile("clip.mp4"), posterFile: posterBlobFile }
  ]);
  if (!item) throw new Error("expected video item");

  await flush();
  await flush();

  expect(captureCalled).toBe(false);
  expect(uploadedPosterFile as File | null).toBe(posterBlobFile);
});

test("video enqueued with null posterFile skips both capturePoster and uploadPoster", async () => {
  let captureCalled = false;
  let uploadPosterCalled = false;

  const manager = createUploadManager({
    uploadVideo: async file => videoMedia(`v-${file.name}`),
    capturePoster: async () => {
      captureCalled = true;
      return null;
    },
    uploadPoster: async mediaId => {
      uploadPosterCalled = true;
      return videoMedia(mediaId);
    }
  });

  const [item] = manager.enqueue(OWNER_ID, [
    { file: videoFile("clip.mp4"), posterFile: null }
  ]);
  if (!item) throw new Error("expected video item");

  await flush();
  await flush();

  expect(captureCalled).toBe(false);
  expect(uploadPosterCalled).toBe(false);
});

test("video enqueued with pre-captured poster uses it and skips capturePoster", async () => {
  let captureCalled = false;
  let uploadedPosterFile: File | null = null;

  const posterBlobFile = new File(["pre-captured"], "poster.webp", {
    type: "image/webp"
  });

  const manager = createUploadManager({
    uploadVideo: async file => videoMedia(`v-${file.name}`),
    capturePoster: async () => {
      captureCalled = true;
      return new File(["unexpected"], "unexpected.webp", {
        type: "image/webp"
      });
    },
    uploadPoster: async (mediaId, posterFile) => {
      uploadedPosterFile = posterFile;
      return videoMedia(mediaId);
    }
  });

  const [item] = manager.enqueue(OWNER_ID, [
    { file: videoFile("clip.mp4"), posterFile: posterBlobFile }
  ]);
  if (!item) throw new Error("expected video item");

  await flush();
  await flush();

  expect(captureCalled).toBe(false);
  expect(uploadedPosterFile as File | null).toBe(posterBlobFile);
});

test("video enqueued with null posterFile skips both capturePoster and uploadPoster", async () => {
  let captureCalled = false;
  let uploadPosterCalled = false;

  const manager = createUploadManager({
    uploadVideo: async file => videoMedia(`v-${file.name}`),
    capturePoster: async () => {
      captureCalled = true;
      return null;
    },
    uploadPoster: async mediaId => {
      uploadPosterCalled = true;
      return videoMedia(mediaId);
    }
  });

  const [item] = manager.enqueue(OWNER_ID, [
    { file: videoFile("clip.mp4"), posterFile: null }
  ]);
  if (!item) throw new Error("expected video item");

  await flush();
  await flush();

  expect(captureCalled).toBe(false);
  expect(uploadPosterCalled).toBe(false);
});

test("poster capture or upload failure does not break video upload", async () => {
  const managerWithFailedCapture = createUploadManager({
    uploadVideo: async file => videoMedia(`v-${file.name}`),
    capturePoster: async () => {
      throw new Error("capture exploded");
    },
    uploadPoster: async () => {
      throw new Error("should not be called");
    }
  });

  const [item1] = managerWithFailedCapture.enqueue(OWNER_ID, [
    videoFile("clip1.mp4")
  ]);
  await flush();
  await flush();

  const snapshot1 = managerWithFailedCapture.getSnapshot();
  expect(snapshot1.find(it => it.id === item1?.id)?.status).toBe("done");
  expect(snapshot1.find(it => it.id === item1?.id)?.mediaId).toBe(
    "v-clip1.mp4"
  );

  const managerWithFailedPosterUpload = createUploadManager({
    uploadVideo: async file => videoMedia(`v-${file.name}`),
    capturePoster: async () =>
      new File(["poster"], "p.webp", { type: "image/webp" }),
    uploadPoster: async () => {
      throw new Error("poster network failed");
    }
  });

  const [item2] = managerWithFailedPosterUpload.enqueue(OWNER_ID, [
    videoFile("clip2.mp4")
  ]);
  await flush();
  await flush();

  const snapshot2 = managerWithFailedPosterUpload.getSnapshot();
  expect(snapshot2.find(it => it.id === item2?.id)?.status).toBe("done");
  expect(snapshot2.find(it => it.id === item2?.id)?.mediaId).toBe(
    "v-clip2.mp4"
  );
});

test("video upload respects session guard", async () => {
  const manager = createUploadManager({
    getCurrentOwnerId: () => "another-user",
    uploadVideo: () => Promise.resolve(videoMedia("v1"))
  });

  const [item] = manager.enqueue(OWNER_ID, [videoFile("clip.mp4")]);
  await flush();

  const current = manager.getSnapshot().find(it => it.id === item?.id);
  expect(current?.status).toBe("error");
  expect(current?.error).toBe("Not uploaded. Your session changed");
  expect(current?.retryable).toBe(false);
});
