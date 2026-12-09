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
  validatePickedImageFile,
  validateVideoFile,
  type UploadStatus
} from "./manager";
import type {
  NormalizeVideoOptions,
  NormalizeVideoResult
} from "../video/normalize";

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

test("validatePickedImageFile accepts HEIC by MIME or extension and rejects unsupported or oversized files", () => {
  expect(validatePickedImageFile(imageFile("a.jpg", "image/jpeg"))).toBeNull();
  expect(validatePickedImageFile(imageFile("b.heic", "image/heic"))).toBeNull();
  expect(validatePickedImageFile(imageFile("c.heif", "image/heif"))).toBeNull();
  expect(validatePickedImageFile(imageFile("IMG_0001.HEIC", ""))).toBeNull();
  expect(validatePickedImageFile(imageFile("photo.heif", ""))).toBeNull();

  expect(validatePickedImageFile(imageFile("bad.bmp", "image/bmp"))).toBe(
    "Unsupported image format. Use a JPEG, PNG, GIF, WebP, AVIF, or HEIC."
  );
  expect(validatePickedImageFile(imageFile("scan.tiff", "image/tiff"))).toBe(
    "Unsupported image format. Use a JPEG, PNG, GIF, WebP, AVIF, or HEIC."
  );

  const oversizeHeic = new File(
    [new Uint8Array(30 * 1024 * 1024)],
    "huge.heic",
    { type: "image/heic" }
  );
  expect(validatePickedImageFile(oversizeHeic)).toBe(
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

async function passthroughNormalizeVideo({
  file
}: NormalizeVideoOptions): Promise<NormalizeVideoResult> {
  return {
    file,
    didOptimize: false,
    duration: 3
  };
}

test("isVideoFile and validateVideoFile accept valid videos and reject invalid ones", () => {
  expect(isVideoFile(videoFile("test.mp4", "video/mp4"))).toBe(true);
  expect(isVideoFile(videoFile("test.mov", "video/quicktime"))).toBe(true);
  expect(isVideoFile(videoFile("test.webm", "video/webm"))).toBe(true);
  expect(isVideoFile(videoFile("test.mkv", "video/x-matroska"))).toBe(true);
  expect(isVideoFile(videoFile("test.mp4", "application/octet-stream"))).toBe(
    true
  );
  expect(isVideoFile(videoFile("test.mov", ""))).toBe(true);
  expect(isVideoFile(videoFile("test.webm", ""))).toBe(true);
  expect(isVideoFile(videoFile("test.mkv", ""))).toBe(true);
  expect(isVideoFile(imageFile("test.jpg", "image/jpeg"))).toBe(false);

  expect(validateVideoFile(videoFile("test.mp4", "video/mp4"))).toBeNull();
  expect(
    validateVideoFile(videoFile("test.mov", "video/quicktime"))
  ).toBeNull();
  expect(validateVideoFile(videoFile("test.webm", "video/webm"))).toBeNull();
  expect(
    validateVideoFile(videoFile("test.mkv", "video/x-matroska"))
  ).toBeNull();

  expect(
    validateVideoFile(
      new File([new Uint8Array(10)], "bad.avi", { type: "video/x-msvideo" })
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
    uploadVideo: () => new Promise(() => {}),
    normalizeVideo: () => new Promise(() => {})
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
    normalizeVideo: passthroughNormalizeVideo,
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
    normalizeVideo: passthroughNormalizeVideo,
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
    normalizeVideo: passthroughNormalizeVideo,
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
    normalizeVideo: passthroughNormalizeVideo,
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
    normalizeVideo: passthroughNormalizeVideo,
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
    normalizeVideo: passthroughNormalizeVideo,
    uploadVideo: () => Promise.resolve(videoMedia("v1"))
  });

  const [item] = manager.enqueue(OWNER_ID, [videoFile("clip.mp4")]);
  await flush();

  const current = manager.getSnapshot().find(it => it.id === item?.id);
  expect(current?.status).toBe("error");
  expect(current?.error).toBe("Not uploaded. Your session changed");
  expect(current?.retryable).toBe(false);
});

test("direct-upload video skips optimizing and transitions straight to uploading", async () => {
  const observedStatuses: UploadStatus[] = [];
  const manager = createUploadManager({
    normalizeVideo: async ({ file }) => ({
      file,
      didOptimize: false,
      duration: 5
    }),
    uploadVideo: async file => videoMedia(`v-${file.name}`),
    capturePoster: async () => null
  });

  manager.subscribe(() => {
    const item = manager.getSnapshot()[0];
    if (item && observedStatuses.at(-1) !== item.status) {
      observedStatuses.push(item.status);
    }
  });

  manager.enqueue(OWNER_ID, [videoFile("direct.mp4")]);
  await flush();

  expect(observedStatuses).not.toContain("optimizing");
  expect(observedStatuses).toEqual(["queued", "uploading", "done"]);
});

test("two optimizing videos serialize 1-at-a-time while images upload concurrently", async () => {
  const optGates = new Map<
    string,
    ReturnType<typeof deferred<NormalizeVideoResult>>
  >();
  const uploadImageGates = new Map<
    string,
    ReturnType<typeof deferred<MediaView>>
  >();
  const uploadVideoGates = new Map<
    string,
    ReturnType<typeof deferred<MediaView>>
  >();
  let activeOptimizations = 0;
  let maxActiveOptimizations = 0;
  let activeUploads = 0;
  let maxActiveUploads = 0;

  const manager = createUploadManager({
    normalizeVideo: ({ file, onStage, onProgress }) => {
      activeOptimizations += 1;
      maxActiveOptimizations = Math.max(
        maxActiveOptimizations,
        activeOptimizations
      );
      onStage?.("optimizing");
      onProgress?.({
        progress: 0.4,
        etaSeconds: 12,
        realtimeFactor: 1,
        elapsedMs: 100
      });
      const gate = deferred<NormalizeVideoResult>();
      optGates.set(file.name, gate);
      return gate.promise.finally(() => {
        activeOptimizations -= 1;
      });
    },
    upload: file => {
      activeUploads += 1;
      maxActiveUploads = Math.max(maxActiveUploads, activeUploads);
      const gate = deferred<MediaView>();
      uploadImageGates.set(file.name, gate);
      return gate.promise.finally(() => {
        activeUploads -= 1;
      });
    },
    uploadVideo: file => {
      activeUploads += 1;
      maxActiveUploads = Math.max(maxActiveUploads, activeUploads);
      const gate = deferred<MediaView>();
      uploadVideoGates.set(file.name, gate);
      return gate.promise.finally(() => {
        activeUploads -= 1;
      });
    },
    capturePoster: async () => null
  });

  const [v1, v2, img1, img2] = manager.enqueue(OWNER_ID, [
    videoFile("v1.mp4"),
    videoFile("v2.mp4"),
    imageFile("a.jpg"),
    imageFile("b.jpg")
  ]);

  expect(optGates.has("v1.mp4")).toBe(true);
  expect(optGates.has("v2.mp4")).toBe(false);
  expect(uploadImageGates.has("a.jpg")).toBe(true);
  expect(uploadImageGates.has("b.jpg")).toBe(true);

  const snap1 = manager.getSnapshot();
  expect(snap1.find(it => it.id === v1?.id)).toMatchObject({
    status: "optimizing",
    progress: 0.4,
    etaSeconds: 12,
    stageLabel: "Optimizing video"
  });
  expect(snap1.find(it => it.id === v2?.id)?.status).toBe("queued");
  expect(snap1.find(it => it.id === img1?.id)?.status).toBe("uploading");
  expect(snap1.find(it => it.id === img2?.id)?.status).toBe("uploading");

  uploadImageGates.get("a.jpg")?.resolve(media("m-a"));
  uploadImageGates.get("b.jpg")?.resolve(media("m-b"));
  await flush();

  optGates.get("v1.mp4")?.resolve({
    file: videoFile("v1.mp4"),
    didOptimize: true,
    duration: 4
  });
  await flush();

  expect(uploadVideoGates.has("v1.mp4")).toBe(true);
  expect(optGates.has("v2.mp4")).toBe(true);
  expect(manager.getSnapshot().find(it => it.id === v1?.id)?.status).toBe(
    "uploading"
  );
  expect(manager.getSnapshot().find(it => it.id === v2?.id)?.status).toBe(
    "optimizing"
  );

  uploadVideoGates.get("v1.mp4")?.resolve(videoMedia("mv1"));
  optGates.get("v2.mp4")?.resolve({
    file: videoFile("v2.mp4"),
    didOptimize: true,
    duration: 4
  });
  await flush();
  uploadVideoGates.get("v2.mp4")?.resolve(videoMedia("mv2"));
  await flush();

  expect(maxActiveOptimizations).toBe(1);
  expect(maxActiveUploads).toBe(2);
  expect(manager.getSnapshot().every(it => it.status === "done")).toBe(true);
});

test("removing an optimizing video aborts its signal without emitting error and starts next video", async () => {
  const gates = new Map<
    string,
    ReturnType<typeof deferred<NormalizeVideoResult>>
  >();
  const signals = new Map<string, AbortSignal | undefined>();
  const statusesSeen = new Map<string, UploadStatus[]>();

  const manager = createUploadManager({
    normalizeVideo: ({ file, onStage, signal }) => {
      signals.set(file.name, signal);
      onStage?.("optimizing");
      const gate = deferred<NormalizeVideoResult>();
      gates.set(file.name, gate);
      return gate.promise;
    },
    uploadVideo: async file => videoMedia(`v-${file.name}`),
    capturePoster: async () => null
  });

  manager.subscribe(() => {
    for (const item of manager.getSnapshot()) {
      const list = statusesSeen.get(item.id) ?? [];
      if (list.at(-1) !== item.status) {
        list.push(item.status);
        statusesSeen.set(item.id, list);
      }
    }
  });

  const [v1, v2] = manager.enqueue(OWNER_ID, [
    videoFile("first.mp4"),
    videoFile("second.mp4")
  ]);
  if (!v1 || !v2) throw new Error("expected two videos");

  expect(manager.getSnapshot().find(it => it.id === v1.id)?.status).toBe(
    "optimizing"
  );
  expect(signals.get("first.mp4")?.aborted).toBe(false);

  manager.remove(v1.id);

  expect(signals.get("first.mp4")?.aborted).toBe(true);
  expect(statusesSeen.get(v1.id) ?? []).not.toContain("error");
  expect(gates.has("second.mp4")).toBe(true);
  expect(manager.getSnapshot().find(it => it.id === v2.id)?.status).toBe(
    "optimizing"
  );

  gates.get("first.mp4")?.reject(new DOMException("Aborted", "AbortError"));
  gates.get("second.mp4")?.resolve({
    file: videoFile("second.mp4"),
    didOptimize: true,
    duration: 2
  });
  await flush();

  expect(statusesSeen.get(v1.id) ?? []).not.toContain("error");
  expect(manager.getSnapshot()).toHaveLength(1);
  expect(manager.getSnapshot()[0]).toMatchObject({
    id: v2.id,
    status: "done"
  });
});

test("removing an uploading video aborts its signal without emitting error", async () => {
  let uploadSignal: AbortSignal | undefined;
  const uploadGate = deferred<MediaView>();
  const statusesSeen: UploadStatus[] = [];

  const manager = createUploadManager({
    normalizeVideo: passthroughNormalizeVideo,
    uploadVideo: (_file, _ownerId, _onProgress, signal) => {
      uploadSignal = signal;
      return uploadGate.promise;
    },
    capturePoster: async () => null
  });

  manager.subscribe(() => {
    const item = manager.getSnapshot()[0];
    if (item && statusesSeen.at(-1) !== item.status) {
      statusesSeen.push(item.status);
    }
  });

  const [item] = manager.enqueue(OWNER_ID, [videoFile("uploading.mp4")]);
  if (!item) throw new Error("expected video item");
  await flush();

  expect(manager.getSnapshot()[0]?.status).toBe("uploading");
  expect(uploadSignal?.aborted).toBe(false);

  manager.remove(item.id);

  expect(uploadSignal?.aborted).toBe(true);
  expect(manager.getSnapshot()).toHaveLength(0);

  uploadGate.reject(new DOMException("Aborted", "AbortError"));
  await flush();

  expect(statusesSeen).not.toContain("error");
});

test("post-optimization poster capture runs when posterFile was null and didOptimize is true, and skips when didOptimize is false", async () => {
  const optimizedFile = videoFile("clip.mp4", "video/mp4", 500);
  const capturedPoster = new File(["poster"], "clip.webp", {
    type: "image/webp"
  });
  const capturedInputs: File[] = [];
  const uploadedPosters: Array<{ mediaId: string; poster: File }> = [];

  const managerOpt = createUploadManager({
    normalizeVideo: async ({ onStage }) => {
      onStage?.("optimizing");
      return { file: optimizedFile, didOptimize: true, duration: 3 };
    },
    uploadVideo: async file => videoMedia(`v-${file.name}`),
    capturePoster: async file => {
      capturedInputs.push(file);
      return capturedPoster;
    },
    uploadPoster: async (mediaId, poster) => {
      uploadedPosters.push({ mediaId, poster });
      return videoMedia(mediaId);
    }
  });

  const [optItem] = managerOpt.enqueue(OWNER_ID, [
    { file: videoFile("clip.mkv", "video/x-matroska"), posterFile: null }
  ]);
  if (!optItem) throw new Error("expected video item");
  const initialPreviewUrl = optItem.previewUrl;

  await flush();
  await flush();

  expect(capturedInputs).toEqual([optimizedFile]);
  expect(uploadedPosters).toEqual([
    { mediaId: "v-clip.mp4", poster: capturedPoster }
  ]);
  const updatedOptItem = managerOpt.getSnapshot()[0];
  expect(updatedOptItem?.previewUrl).not.toBe(initialPreviewUrl);

  let directCaptureCalled = false;
  let directUploadPosterCalled = false;
  const managerDirect = createUploadManager({
    normalizeVideo: passthroughNormalizeVideo,
    uploadVideo: async file => videoMedia(`v-${file.name}`),
    capturePoster: async () => {
      directCaptureCalled = true;
      return capturedPoster;
    },
    uploadPoster: async mediaId => {
      directUploadPosterCalled = true;
      return videoMedia(mediaId);
    }
  });

  managerDirect.enqueue(OWNER_ID, [
    { file: videoFile("direct.mp4", "video/mp4"), posterFile: null }
  ]);
  await flush();
  await flush();

  expect(directCaptureCalled).toBe(false);
  expect(directUploadPosterCalled).toBe(false);
});

test("VideoPolicyError sets retryable false while transient optimization errors stay retryable", async () => {
  let policyAttempts = 0;
  const policyManager = createUploadManager({
    normalizeVideo: async () => {
      policyAttempts += 1;
      const err = new Error("Video exceeds 3 minute limit");
      err.name = "VideoPolicyError";
      throw err;
    },
    uploadVideo: async file => videoMedia(`v-${file.name}`)
  });

  const [policyItem] = policyManager.enqueue(OWNER_ID, [videoFile("long.mp4")]);
  if (!policyItem) throw new Error("expected policy item");
  await flush();

  expect(policyManager.getSnapshot()[0]).toMatchObject({
    status: "error",
    retryable: false,
    error: "Video exceeds 3 minute limit"
  });
  policyManager.retry(policyItem.id);
  await flush();
  expect(policyAttempts).toBe(1);

  let transientAttempts = 0;
  const transientManager = createUploadManager({
    normalizeVideo: async ({ file }) => {
      transientAttempts += 1;
      if (transientAttempts === 1) {
        throw new Error("Decoder hiccup");
      }
      return { file, didOptimize: true, duration: 3 };
    },
    uploadVideo: async file => videoMedia(`v-${file.name}`),
    capturePoster: async () => null
  });

  const [transientItem] = transientManager.enqueue(OWNER_ID, [
    videoFile("flaky.mp4")
  ]);
  if (!transientItem) throw new Error("expected transient item");
  await flush();

  expect(transientManager.getSnapshot()[0]).toMatchObject({
    status: "error",
    retryable: true,
    error: "Decoder hiccup"
  });

  transientManager.retry(transientItem.id);
  await flush();
  expect(transientAttempts).toBe(2);
  expect(transientManager.getSnapshot()[0]).toMatchObject({
    status: "done",
    mediaId: "v-flaky.mp4"
  });
});

test("native capture source lifecycle notifies listeners and aborts on remove", async () => {
  let nativeCaptureEvents = 0;
  let capturedEl: HTMLVideoElement | null = null;
  let abortedError: unknown = null;

  const manager = createUploadManager({
    normalizeVideo: async ({ file, acquireNativeVideoElement, onStage }) => {
      onStage?.("optimizing");
      const acquired = await acquireNativeVideoElement!(file);
      capturedEl = acquired.video;
      acquired.release();
      return { file, didOptimize: true, duration: 2 };
    },
    uploadVideo: async file => videoMedia(`v-${file.name}`),
    capturePoster: async () => null
  });

  const unsubscribe = manager.subscribeNativeCapture(() => {
    nativeCaptureEvents += 1;
  });

  expect(manager.getNativeCaptureSource()).toBeNull();
  manager.enqueue(OWNER_ID, [videoFile("native.mp4")]);

  const source = manager.getNativeCaptureSource();
  expect(source).not.toBeNull();
  expect(nativeCaptureEvents).toBe(1);

  const fakeEl = { tagName: "VIDEO" } as unknown as HTMLVideoElement;
  source?.onReady(fakeEl);
  await flush();

  expect(capturedEl as HTMLVideoElement | null).toBe(fakeEl);
  expect(manager.getNativeCaptureSource()).toBeNull();
  expect(nativeCaptureEvents).toBe(2);
  expect(manager.getSnapshot()[0]?.status).toBe("done");
  unsubscribe();

  const abortManager = createUploadManager({
    normalizeVideo: async ({ file, acquireNativeVideoElement, onStage }) => {
      onStage?.("optimizing");
      try {
        await acquireNativeVideoElement!(file);
      } catch (err) {
        abortedError = err;
        throw err;
      }
      return { file, didOptimize: true, duration: 2 };
    }
  });

  const [abortItem] = abortManager.enqueue(OWNER_ID, [
    videoFile("abort-native.mp4")
  ]);
  if (!abortItem) throw new Error("expected abort item");
  expect(abortManager.getNativeCaptureSource()).not.toBeNull();

  abortManager.remove(abortItem.id);
  await flush();

  expect(abortManager.getNativeCaptureSource()).toBeNull();
  expect(abortedError).toBeInstanceOf(DOMException);
  expect((abortedError as DOMException).name).toBe("AbortError");
});

test("removeMany aborts optimizing and uploading items atomically and advances the next queued video", async () => {
  const optGates = new Map<
    string,
    ReturnType<typeof deferred<NormalizeVideoResult>>
  >();
  const optSignals = new Map<string, AbortSignal | undefined>();
  const uploadGates = new Map<string, ReturnType<typeof deferred<MediaView>>>();
  const uploadSignals = new Map<string, AbortSignal | undefined>();

  const manager = createUploadManager({
    normalizeVideo: ({ file, onStage, signal }) => {
      optSignals.set(file.name, signal);
      // The advancing item stays silent so pump adds no emission of its own.
      if (file.name !== "next.mp4") onStage?.("optimizing");
      const gate = deferred<NormalizeVideoResult>();
      optGates.set(file.name, gate);
      return gate.promise;
    },
    uploadVideo: (file, _ownerId, _onProgress, signal) => {
      uploadSignals.set(file.name, signal);
      const gate = deferred<MediaView>();
      uploadGates.set(file.name, gate);
      return gate.promise;
    },
    capturePoster: async () => null
  });

  const [uploading] = manager.enqueue(OWNER_ID, [videoFile("uploading.mp4")]);
  if (!uploading) throw new Error("expected the uploading video to be tracked");
  optGates.get("uploading.mp4")?.resolve({
    file: videoFile("uploading.mp4"),
    didOptimize: true,
    duration: 3
  });
  await flush();
  expect(
    manager.getSnapshot().find(item => item.id === uploading.id)?.status
  ).toBe("uploading");

  const [optimizing, queuedSibling, next] = manager.enqueue(OWNER_ID, [
    videoFile("optimizing.mp4"),
    videoFile("queued-sibling.mp4"),
    videoFile("next.mp4")
  ]);
  if (!optimizing || !queuedSibling || !next) {
    throw new Error("expected the queued videos to be tracked");
  }
  expect(optGates.has("optimizing.mp4")).toBe(true);
  expect(optGates.has("queued-sibling.mp4")).toBe(false);
  expect(optGates.has("next.mp4")).toBe(false);
  expect(
    manager.getSnapshot().find(item => item.id === optimizing.id)?.status
  ).toBe("optimizing");

  const removedIds = [uploading.id, optimizing.id, queuedSibling.id];
  const removedUrls = manager
    .getSnapshot()
    .filter(item => removedIds.includes(item.id))
    .map(item => item.previewUrl);
  expect(removedUrls).toHaveLength(3);

  const originalRevoke = URL.revokeObjectURL;
  const revokedUrls: string[] = [];
  URL.revokeObjectURL = (url: string) => {
    revokedUrls.push(url);
    originalRevoke(url);
  };
  let emissions = 0;
  const unsubscribe = manager.subscribe(() => {
    emissions += 1;
  });
  try {
    manager.removeMany([...removedIds, optimizing.id]);
  } finally {
    unsubscribe();
    URL.revokeObjectURL = originalRevoke;
  }

  expect(emissions).toBe(1);
  expect([...revokedUrls].sort()).toEqual([...removedUrls].sort());
  expect(uploadSignals.get("uploading.mp4")?.aborted).toBe(true);
  expect(optSignals.get("optimizing.mp4")?.aborted).toBe(true);
  expect(optGates.has("queued-sibling.mp4")).toBe(false);
  expect(optSignals.has("queued-sibling.mp4")).toBe(false);
  expect(optGates.has("next.mp4")).toBe(true);
  expect(manager.getSnapshot().map(item => item.id)).toEqual([next.id]);

  optGates
    .get("optimizing.mp4")
    ?.reject(new DOMException("Aborted", "AbortError"));
  uploadGates
    .get("uploading.mp4")
    ?.reject(new DOMException("Aborted", "AbortError"));
  optGates.get("next.mp4")?.resolve({
    file: videoFile("next.mp4"),
    didOptimize: true,
    duration: 2
  });
  await flush();
  uploadGates.get("next.mp4")?.resolve(videoMedia("v-next.mp4"));
  await flush();
  await flush();

  expect(optGates.has("queued-sibling.mp4")).toBe(false);
  expect(manager.getSnapshot()).toHaveLength(1);
  expect(manager.getSnapshot()[0]).toMatchObject({
    id: next.id,
    status: "done",
    mediaId: "v-next.mp4"
  });
});

test("removeMany with empty or unknown ids is a no-op", () => {
  const manager = createUploadManager({ upload: neverResolvingUpload() });
  const [item] = manager.enqueue(OWNER_ID, [imageFile("keep.jpg")]);
  if (!item) throw new Error("expected the upload to be tracked");

  const before = manager.getSnapshot();
  let emissions = 0;
  const unsubscribe = manager.subscribe(() => {
    emissions += 1;
  });
  manager.removeMany([]);
  manager.removeMany(["missing-id", "also-missing"]);
  unsubscribe();

  expect(emissions).toBe(0);
  expect(manager.getSnapshot()).toBe(before);

  manager.clear();
});

test("retryMany resets only matching retryable failed items in a single update", async () => {
  let shouldFail = true;
  const uploadedNames: string[] = [];
  const manager = createUploadManager({
    upload: file => {
      uploadedNames.push(file.name);
      return shouldFail && file.name !== "ok.jpg"
        ? Promise.reject({ value: { message: "offline" } })
        : Promise.resolve(media(`m-${file.name}`));
    }
  });

  manager.enqueue(OWNER_ID, [
    imageFile("flaky-1.jpg"),
    imageFile("flaky-2.jpg"),
    imageFile("other.jpg"),
    imageFile("bad.heic", "image/heic"),
    imageFile("ok.jpg")
  ]);
  await flush();
  await flush();

  const byName = (name: string) =>
    manager.getSnapshot().find(item => item.fileName === name);
  const flaky1 = byName("flaky-1.jpg");
  const flaky2 = byName("flaky-2.jpg");
  const otherBefore = byName("other.jpg");
  const badBefore = byName("bad.heic");
  const okBefore = byName("ok.jpg");
  if (!flaky1 || !flaky2 || !otherBefore || !badBefore || !okBefore) {
    throw new Error("expected every upload to be tracked");
  }
  expect(flaky1).toMatchObject({ status: "error", retryable: true });
  expect(flaky2).toMatchObject({ status: "error", retryable: true });
  expect(otherBefore).toMatchObject({ status: "error", retryable: true });
  expect(badBefore).toMatchObject({ status: "error", retryable: false });
  expect(okBefore).toMatchObject({ status: "done" });

  shouldFail = false;
  uploadedNames.length = 0;

  let firstSnapshot: ReturnType<typeof manager.getSnapshot> | undefined;
  const unsubscribe = manager.subscribe(() => {
    if (!firstSnapshot) firstSnapshot = manager.getSnapshot();
  });
  manager.retryMany([
    flaky1.id,
    flaky2.id,
    badBefore.id,
    okBefore.id,
    flaky1.id,
    "missing-id"
  ]);
  unsubscribe();

  // The first emission carries both resets together, before pump re-uploads.
  expect(firstSnapshot?.find(item => item.id === flaky1.id)).toMatchObject({
    status: "queued",
    error: null
  });
  expect(firstSnapshot?.find(item => item.id === flaky2.id)).toMatchObject({
    status: "queued",
    error: null
  });
  expect(firstSnapshot?.find(item => item.id === badBefore.id)).toBe(badBefore);
  expect(firstSnapshot?.find(item => item.id === otherBefore.id)).toBe(
    otherBefore
  );
  expect(firstSnapshot?.find(item => item.id === okBefore.id)).toBe(okBefore);

  await flush();
  await flush();

  expect(byName("flaky-1.jpg")).toMatchObject({
    status: "done",
    mediaId: "m-flaky-1.jpg",
    error: null
  });
  expect(byName("flaky-2.jpg")).toMatchObject({
    status: "done",
    mediaId: "m-flaky-2.jpg",
    error: null
  });
  expect(byName("other.jpg")).toMatchObject({
    status: "error",
    retryable: true,
    error: "offline"
  });
  expect(byName("bad.heic")).toMatchObject({
    status: "error",
    retryable: false
  });
  expect([...uploadedNames].sort()).toEqual(["flaky-1.jpg", "flaky-2.jpg"]);

  const beforeNoop = manager.getSnapshot();
  let emissions = 0;
  const unsubscribeNoop = manager.subscribe(() => {
    emissions += 1;
  });
  manager.retryMany([badBefore.id, okBefore.id, "missing-id"]);
  manager.retryMany([]);
  unsubscribeNoop();
  expect(emissions).toBe(0);
  expect(manager.getSnapshot()).toBe(beforeNoop);
});
