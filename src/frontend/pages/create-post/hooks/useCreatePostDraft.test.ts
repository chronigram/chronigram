import { describe, expect, it } from "bun:test";

import {
  getAnimatedCropStatus,
  isFullFrame,
  isPristine,
  shouldShowCropResetButton,
  shouldShowReset,
  type CropStatusInput
} from "@/frontend/components/crop/crop-status";
import type { DeviceCapabilities } from "@/frontend/components/upload-manager/video/capabilities";
import type { ProbeDetails } from "@/frontend/components/upload-manager/video/probe";
import {
  VIDEO_AUDIO_UNSUPPORTED_MESSAGE,
  VIDEO_NO_VIDEO_TRACK_MESSAGE,
  VIDEO_TOO_LONG_MESSAGE
} from "@/shared/media";

import {
  evaluatePickedVideoPolicy,
  filterSelectedFiles,
  isVideoItem,
  resolveUploadFile,
  type CropState,
  type SelectedImage
} from "./useCreatePostDraft";

describe("isFullFrame", () => {
  it("returns true when crop matches media dimensions exactly", () => {
    expect(
      isFullFrame(
        { x: 0, y: 0, width: 1200, height: 800 },
        { width: 1200, height: 800 }
      )
    ).toBe(true);
  });

  it("returns true within epsilon tolerance", () => {
    expect(
      isFullFrame(
        { x: 1, y: 0, width: 1199, height: 801 },
        { width: 1200, height: 800 }
      )
    ).toBe(true);
  });

  it("returns false when panned", () => {
    expect(
      isFullFrame(
        { x: 10, y: 0, width: 1200, height: 800 },
        { width: 1200, height: 800 }
      )
    ).toBe(false);
  });

  it("returns false when cropped or zoomed", () => {
    expect(
      isFullFrame(
        { x: 0, y: 0, width: 600, height: 400 },
        { width: 1200, height: 800 }
      )
    ).toBe(false);
  });

  it("returns false when media size is null or invalid", () => {
    expect(isFullFrame({ x: 0, y: 0, width: 1200, height: 800 }, null)).toBe(
      false
    );
    expect(
      isFullFrame(
        { x: 0, y: 0, width: 1200, height: 800 },
        { width: 0, height: 800 }
      )
    ).toBe(false);
  });
});

describe("isPristine", () => {
  it("returns true for untouched initial crop state without pixel crop", () => {
    const crop: CropState = {
      mode: "original",
      zoom: 1,
      crop: { x: 0, y: 0 },
      croppedAreaPixels: null,
      mediaSize: null
    };
    expect(isPristine(crop)).toBe(true);
  });

  it("returns true for original mode with full-frame croppedAreaPixels", () => {
    const crop: CropState = {
      mode: "original",
      zoom: 1,
      crop: { x: 0, y: 0 },
      croppedAreaPixels: { x: 0, y: 0, width: 800, height: 600 },
      mediaSize: { width: 800, height: 600 }
    };
    expect(isPristine(crop)).toBe(true);
  });

  it("returns false when aspect mode is not original", () => {
    const crop: CropState = {
      mode: "1:1",
      zoom: 1,
      crop: { x: 0, y: 0 },
      croppedAreaPixels: { x: 0, y: 0, width: 600, height: 600 },
      mediaSize: { width: 800, height: 600 }
    };
    expect(isPristine(crop)).toBe(false);
  });

  it("returns false when zoomed above threshold", () => {
    const crop: CropState = {
      mode: "original",
      zoom: 1.1,
      crop: { x: 0, y: 0 },
      croppedAreaPixels: { x: 50, y: 30, width: 700, height: 540 },
      mediaSize: { width: 800, height: 600 }
    };
    expect(isPristine(crop)).toBe(false);
  });

  it("returns false when panned away from full frame", () => {
    const crop: CropState = {
      mode: "original",
      zoom: 1,
      crop: { x: 20, y: 0 },
      croppedAreaPixels: { x: 20, y: 0, width: 780, height: 600 },
      mediaSize: { width: 800, height: 600 }
    };
    expect(isPristine(crop)).toBe(false);
  });
});

describe("shouldShowReset", () => {
  it("returns false for pristine initial crop without pixel data", () => {
    const crop: CropState = {
      mode: "original",
      zoom: 1,
      crop: { x: 0, y: 0 },
      croppedAreaPixels: null,
      mediaSize: { width: 800, height: 600 }
    };
    expect(shouldShowReset(crop)).toBe(false);
  });

  it("returns false for pristine full-frame crop", () => {
    const crop: CropState = {
      mode: "original",
      zoom: 1,
      crop: { x: 0, y: 0 },
      croppedAreaPixels: { x: 0, y: 0, width: 800, height: 600 },
      mediaSize: { width: 800, height: 600 }
    };
    expect(shouldShowReset(crop)).toBe(false);
  });

  it("returns true when crop is not pristine", () => {
    const crop: CropState = {
      mode: "4:5",
      zoom: 1,
      crop: { x: 0, y: 0 },
      croppedAreaPixels: { x: 0, y: 0, width: 480, height: 600 },
      mediaSize: { width: 800, height: 600 }
    };
    expect(shouldShowReset(crop)).toBe(true);
  });
});

describe("getAnimatedCropStatus", () => {
  const pristineCrop: CropStatusInput = {
    mode: "original",
    zoom: 1,
    croppedAreaPixels: null,
    mediaSize: { width: 800, height: 600 }
  };

  it("returns none when animated is false or undefined", () => {
    expect(getAnimatedCropStatus(false, pristineCrop)).toBe("none");
    expect(getAnimatedCropStatus(undefined, pristineCrop)).toBe("none");
    expect(
      getAnimatedCropStatus(false, {
        ...pristineCrop,
        mode: "4:5",
        mediaSize: { width: 8000, height: 6000 }
      })
    ).toBe("none");
  });

  it("returns preserved for pristine crop without croppedAreaPixels", () => {
    expect(getAnimatedCropStatus(true, pristineCrop)).toBe("preserved");
  });

  it("returns preserved for original mode with full-frame croppedAreaPixels", () => {
    expect(
      getAnimatedCropStatus(true, {
        mode: "original",
        zoom: 1,
        croppedAreaPixels: { x: 0, y: 0, width: 800, height: 600 },
        mediaSize: { width: 800, height: 600 }
      })
    ).toBe("preserved");
  });

  it("returns flattened-crop when ratio mode changes", () => {
    expect(
      getAnimatedCropStatus(true, {
        ...pristineCrop,
        mode: "4:5",
        croppedAreaPixels: { x: 0, y: 0, width: 480, height: 600 }
      })
    ).toBe("flattened-crop");
  });

  it("returns flattened-crop when zoom is above 1.01", () => {
    expect(getAnimatedCropStatus(true, { ...pristineCrop, zoom: 1.5 })).toBe(
      "flattened-crop"
    );
  });

  it("returns preserved when zoom is 1.005, below the 1.01 threshold", () => {
    expect(
      getAnimatedCropStatus(true, {
        mode: "original",
        zoom: 1.005,
        croppedAreaPixels: null,
        mediaSize: { width: 800, height: 600 }
      })
    ).toBe("preserved");
  });

  it("returns flattened-crop when zoom is 1.02, above the 1.01 threshold", () => {
    expect(
      getAnimatedCropStatus(true, {
        mode: "original",
        zoom: 1.02,
        croppedAreaPixels: null,
        mediaSize: { width: 800, height: 600 }
      })
    ).toBe("flattened-crop");
  });

  it("returns flattened-crop for a panned sub-area croppedAreaPixels", () => {
    expect(
      getAnimatedCropStatus(true, {
        ...pristineCrop,
        croppedAreaPixels: { x: 20, y: 0, width: 780, height: 600 }
      })
    ).toBe("flattened-crop");
  });

  it("returns flattened-oversized for oversized mediaSize when pristine", () => {
    expect(
      getAnimatedCropStatus(true, {
        ...pristineCrop,
        mediaSize: { width: 8000, height: 6000 }
      })
    ).toBe("flattened-oversized");
  });

  it("returns flattened-oversized for oversized mediaSize when cropped", () => {
    expect(
      getAnimatedCropStatus(true, {
        mode: "4:5",
        zoom: 1.5,
        croppedAreaPixels: { x: 0, y: 0, width: 4800, height: 6000 },
        mediaSize: { width: 8000, height: 6000 }
      })
    ).toBe("flattened-oversized");
  });

  it("never returns flattened-oversized when mediaSize is null", () => {
    expect(
      getAnimatedCropStatus(true, { ...pristineCrop, mediaSize: null })
    ).toBe("preserved");
    expect(
      getAnimatedCropStatus(true, {
        ...pristineCrop,
        mode: "4:5",
        mediaSize: null
      })
    ).toBe("flattened-crop");
  });
});

describe("shouldShowCropResetButton", () => {
  const pristineCrop: CropStatusInput = {
    mode: "original",
    zoom: 1,
    croppedAreaPixels: null,
    mediaSize: { width: 800, height: 600 }
  };
  const croppedCrop: CropStatusInput = {
    mode: "4:5",
    zoom: 1.5,
    croppedAreaPixels: { x: 0, y: 0, width: 480, height: 600 },
    mediaSize: { width: 800, height: 600 }
  };
  const oversizedPristineCrop: CropStatusInput = {
    ...pristineCrop,
    mediaSize: { width: 8000, height: 6000 }
  };
  const oversizedCroppedCrop: CropStatusInput = {
    mode: "4:5",
    zoom: 1.5,
    croppedAreaPixels: { x: 0, y: 0, width: 4800, height: 6000 },
    mediaSize: { width: 8000, height: 6000 }
  };

  it("shows Reset for a cropped non-animated image, not for a pristine one", () => {
    expect(
      shouldShowCropResetButton(
        croppedCrop,
        getAnimatedCropStatus(false, croppedCrop)
      )
    ).toBe(true);
    expect(
      shouldShowCropResetButton(
        pristineCrop,
        getAnimatedCropStatus(false, pristineCrop)
      )
    ).toBe(false);
  });

  it("does not duplicate the pill Restore for flattened-crop", () => {
    const status = getAnimatedCropStatus(true, croppedCrop);
    expect(status).toBe("flattened-crop");
    expect(shouldShowCropResetButton(croppedCrop, status)).toBe(false);
  });

  it("shows no Reset for preserved or pristine oversized animated images", () => {
    expect(
      shouldShowCropResetButton(
        pristineCrop,
        getAnimatedCropStatus(true, pristineCrop)
      )
    ).toBe(false);
    const oversizedStatus = getAnimatedCropStatus(true, oversizedPristineCrop);
    expect(oversizedStatus).toBe("flattened-oversized");
    expect(
      shouldShowCropResetButton(oversizedPristineCrop, oversizedStatus)
    ).toBe(false);
  });

  it("shows Reset when an oversized animated image is cropped or zoomed", () => {
    const croppedStatus = getAnimatedCropStatus(true, oversizedCroppedCrop);
    expect(croppedStatus).toBe("flattened-oversized");
    expect(shouldShowCropResetButton(oversizedCroppedCrop, croppedStatus)).toBe(
      true
    );

    const zoomedCrop: CropStatusInput = {
      ...oversizedPristineCrop,
      zoom: 2
    };
    const zoomedStatus = getAnimatedCropStatus(true, zoomedCrop);
    expect(zoomedStatus).toBe("flattened-oversized");
    expect(shouldShowCropResetButton(zoomedCrop, zoomedStatus)).toBe(true);
  });
});

describe("isVideoItem", () => {
  it("returns true for a video item", () => {
    const item = {
      id: "v-1",
      kind: "video" as const,
      originalFile: new File(["v"], "vid.mp4", { type: "video/mp4" }),
      previewUrl: "blob:vid",
      crop: {
        mode: "original" as const,
        zoom: 1,
        crop: { x: 0, y: 0 },
        croppedAreaPixels: null,
        mediaSize: null
      }
    };
    expect(isVideoItem(item)).toBe(true);
  });

  it("returns false for an image item", () => {
    const item = {
      id: "img-1",
      kind: "image" as const,
      originalFile: new File(["p"], "pic.jpg", { type: "image/jpeg" }),
      previewUrl: "blob:pic",
      crop: {
        mode: "original" as const,
        zoom: 1,
        crop: { x: 0, y: 0 },
        croppedAreaPixels: null,
        mediaSize: null
      }
    };
    expect(isVideoItem(item)).toBe(false);
  });

  it("returns false for null or undefined", () => {
    expect(isVideoItem(null)).toBe(false);
    expect(isVideoItem(undefined)).toBe(false);
  });
});

describe("filterSelectedFiles", () => {
  it("accepts all valid files when below max limit without rejections", () => {
    const files = [
      new File(["a"], "a.jpg", { type: "image/jpeg" }),
      new File(["b"], "b.png", { type: "image/png" })
    ];
    const result = filterSelectedFiles(files, 0, 10);
    expect(result.accepted.length).toBe(2);
    expect(result.rejected.length).toBe(0);
  });

  it("silently caps at maxMedia without reporting rejections for excess files", () => {
    const files = Array.from(
      { length: 15 },
      (_, i) =>
        new File([`data-${i}`], `photo-${i}.jpg`, { type: "image/jpeg" })
    );
    const result = filterSelectedFiles(files, 0, 10);
    expect(result.accepted.length).toBe(10);
    expect(result.rejected.length).toBe(0);
  });

  it("silently caps when existing items leave remaining capacity", () => {
    const files = Array.from(
      { length: 5 },
      (_, i) =>
        new File([`data-${i}`], `photo-${i}.jpg`, { type: "image/jpeg" })
    );
    const result = filterSelectedFiles(files, 8, 10);
    expect(result.accepted.length).toBe(2);
    expect(result.rejected.length).toBe(0);
  });

  it("silently ignores files when already at maxMedia", () => {
    const files = [new File(["a"], "a.jpg", { type: "image/jpeg" })];
    const result = filterSelectedFiles(files, 10, 10);
    expect(result.accepted.length).toBe(0);
    expect(result.rejected.length).toBe(0);
  });

  it("records rejections for invalid files up to capacity", () => {
    const files = [
      new File(["doc"], "doc.pdf", { type: "application/pdf" }),
      new File(["img"], "img.webp", { type: "image/webp" })
    ];
    const result = filterSelectedFiles(files, 0, 10);
    expect(result.accepted.length).toBe(1);
    expect(result.rejected.length).toBe(1);
    expect(result.rejected[0]?.name).toBe("doc.pdf");
  });

  it("accepts valid video files (mp4, mov, webm, mkv) alongside images", () => {
    const files = [
      new File(["vid"], "clip.mp4", { type: "video/mp4" }),
      new File(["mov"], "clip.mov", { type: "video/quicktime" }),
      new File(["webm"], "clip.webm", { type: "video/webm" }),
      new File(["mkv"], "clip.mkv", { type: "video/x-matroska" }),
      new File(["img"], "photo.jpg", { type: "image/jpeg" })
    ];
    const result = filterSelectedFiles(files, 0, 10);
    expect(result.accepted.length).toBe(5);
    expect(result.rejected.length).toBe(0);
  });

  it("accepts HEIC files by MIME or empty-type extension and rejects oversized HEIC", () => {
    const oversizeHeic = new File(["big"], "huge.heic", { type: "image/heic" });
    Object.defineProperty(oversizeHeic, "size", { value: 30 * 1024 * 1024 });

    const files = [
      new File(["heic"], "IMG_001.heic", { type: "image/heic" }),
      new File(["heic-empty"], "IMG_002.HEIC", { type: "" }),
      new File(["heif"], "IMG_003.heif", { type: "" }),
      oversizeHeic
    ];
    const result = filterSelectedFiles(files, 0, 10);
    expect(result.accepted.map(f => f.name)).toEqual([
      "IMG_001.heic",
      "IMG_002.HEIC",
      "IMG_003.heif"
    ]);
    expect(result.rejected).toHaveLength(1);
    expect(result.rejected[0]?.name).toBe("huge.heic");
  });

  it("records rejections for invalid video files", () => {
    const oversize = new File(["big"], "huge.mp4", { type: "video/mp4" });
    Object.defineProperty(oversize, "size", { value: 600 * 1024 * 1024 });

    const files = [
      oversize,
      new File(["avi"], "clip.avi", { type: "video/x-msvideo" })
    ];
    const result = filterSelectedFiles(files, 0, 10);
    expect(result.accepted.length).toBe(0);
    expect(result.rejected.length).toBe(2);
    expect(result.rejected[0]?.name).toBe("huge.mp4");
    expect(result.rejected[1]?.name).toBe("clip.avi");
  });
});

describe("evaluatePickedVideoPolicy", () => {
  function makeDeviceCaps(
    overrides: Partial<DeviceCapabilities> = {}
  ): DeviceCapabilities {
    return {
      ua: "Mozilla/5.0",
      isSecureContext: true,
      crossOriginIsolated: false,
      hardwareConcurrency: 8,
      deviceMemory: 8,
      webAssembly: true,
      offscreenCanvas: true,
      requestVideoFrameCallback: true,
      hasVideoDecoder: true,
      hasVideoEncoder: true,
      hasAudioDecoder: true,
      hasAudioEncoder: true,
      hasVideoFrame: true,
      hevcMainSupported: true,
      hevcMain10Supported: true,
      hevcCanPlayTypeMain: "probably",
      hevcCanPlayTypeMain10: "probably",
      mediaCapsMain: null,
      mediaCapsMain10: null,
      canEncodeAudioAac: true,
      nativeAvcEncode1080: true,
      nativeAvcEncode720: true,
      ...overrides
    };
  }

  function makeProbe(overrides: Partial<ProbeDetails> = {}): ProbeDetails {
    return {
      duration: 12.5,
      mimeType: "video/mp4",
      firstTimestamp: 0,
      fileSize: 5_000_000,
      fileType: "video/mp4",
      bitrate: 3_200_000,
      probeMs: 15,
      primaryVideoTrackId: 1,
      video: {
        codec: "hevc",
        codedWidth: 1920,
        codedHeight: 1080,
        displayWidth: 1920,
        displayHeight: 1080,
        fps: 30,
        canDecodeNative: true
      },
      audio: {
        tracks: [{ id: 2, codec: "aac", channels: 2, sampleRate: 48000 }],
        chosenTrackId: 2,
        chosenCodec: "aac"
      },
      ...overrides
    };
  }

  it("rejects >180s HEVC with VIDEO_TOO_LONG_MESSAGE", () => {
    const result = evaluatePickedVideoPolicy(
      makeProbe({ duration: 181 }),
      makeDeviceCaps()
    );
    expect(result).toEqual({
      ok: false,
      reason: VIDEO_TOO_LONG_MESSAGE
    });
  });

  it("accepts >180s compliant H.264 + AAC MP4 on direct path with slowOptimizeWarning false", () => {
    const result = evaluatePickedVideoPolicy(
      makeProbe({
        duration: 300,
        mimeType: "video/mp4",
        video: {
          codec: "avc",
          codedWidth: 1920,
          codedHeight: 1080,
          displayWidth: 1920,
          displayHeight: 1080,
          fps: 30,
          canDecodeNative: true
        }
      }),
      makeDeviceCaps()
    );
    expect(result).toEqual({
      ok: true,
      slowOptimizeWarning: false,
      duration: 300,
      mediaSize: { width: 1920, height: 1080 }
    });
  });

  it("rejects no-video and audio-unsupported", () => {
    const noVideo = evaluatePickedVideoPolicy(
      makeProbe({ video: null }),
      makeDeviceCaps()
    );
    expect(noVideo).toEqual({
      ok: false,
      reason: VIDEO_NO_VIDEO_TRACK_MESSAGE
    });

    const audioUnsupported = evaluatePickedVideoPolicy(
      makeProbe({
        audio: {
          tracks: [{ id: 2, codec: "opus", channels: 2, sampleRate: 48000 }],
          chosenTrackId: 2,
          chosenCodec: "opus"
        }
      }),
      makeDeviceCaps({ canEncodeAudioAac: false })
    );
    expect(audioUnsupported).toEqual({
      ok: false,
      reason: VIDEO_AUDIO_UNSUPPORTED_MESSAGE
    });
  });

  it("derives slowOptimizeWarning true when decode falls back via needs-trial or browser lacks WebCodecs and false when WebCodecs handles both", () => {
    const slowNoWebCodecs = evaluatePickedVideoPolicy(
      makeProbe({
        video: {
          codec: "hevc",
          codedWidth: 1920,
          codedHeight: 1080,
          displayWidth: 1920,
          displayHeight: 1080,
          fps: 30,
          canDecodeNative: false
        }
      }),
      makeDeviceCaps({
        nativeAvcEncode1080: false,
        webAssembly: true
      })
    );
    expect(slowNoWebCodecs.ok).toBe(true);
    if (slowNoWebCodecs.ok) {
      expect(slowNoWebCodecs.slowOptimizeWarning).toBe(true);
    }

    const slowDecodeOnly = evaluatePickedVideoPolicy(
      makeProbe({
        video: {
          codec: "hevc",
          codedWidth: 1920,
          codedHeight: 1080,
          displayWidth: 1920,
          displayHeight: 1080,
          fps: 30,
          canDecodeNative: false
        }
      }),
      makeDeviceCaps({
        nativeAvcEncode1080: true,
        webAssembly: true
      })
    );
    expect(slowDecodeOnly.ok).toBe(true);
    if (slowDecodeOnly.ok) {
      expect(slowDecodeOnly.slowOptimizeWarning).toBe(true);
    }

    const fast = evaluatePickedVideoPolicy(
      makeProbe({
        video: {
          codec: "hevc",
          codedWidth: 1920,
          codedHeight: 1080,
          displayWidth: 1920,
          displayHeight: 1080,
          fps: 30,
          canDecodeNative: true
        }
      }),
      makeDeviceCaps({
        nativeAvcEncode1080: true,
        webAssembly: true
      })
    );
    expect(fast.ok).toBe(true);
    if (fast.ok) {
      expect(fast.slowOptimizeWarning).toBe(false);
    }
  });

  it("backfills duration and mediaSize from probe", () => {
    const valid = evaluatePickedVideoPolicy(
      makeProbe({
        duration: 42.5,
        video: {
          codec: "avc",
          codedWidth: 1280,
          codedHeight: 720,
          displayWidth: 1280,
          displayHeight: 720,
          fps: 30,
          canDecodeNative: true
        }
      }),
      makeDeviceCaps()
    );
    expect(valid).toEqual({
      ok: true,
      slowOptimizeWarning: false,
      duration: 42.5,
      mediaSize: { width: 1280, height: 720 }
    });

    const zeroValues = evaluatePickedVideoPolicy(
      makeProbe({
        duration: 0,
        video: {
          codec: "avc",
          codedWidth: 0,
          codedHeight: 0,
          displayWidth: 0,
          displayHeight: 0,
          fps: 30,
          canDecodeNative: true
        }
      }),
      makeDeviceCaps()
    );
    expect(zeroValues).toEqual({
      ok: true,
      slowOptimizeWarning: false,
      duration: undefined,
      mediaSize: null
    });
  });
});

describe("resolveUploadFile", () => {
  const decodable = new Set(["image/jpeg", "image/png", "image/webp"]);
  const normalMediaSize = { width: 1000, height: 800 };
  const oversizedMediaSize = { width: 8000, height: 6000 };

  const makeImage = (options: {
    type: string;
    pristine: boolean;
    mediaSize?: { width: number; height: number };
    croppedAreaPixels?: {
      x: number;
      y: number;
      width: number;
      height: number;
    } | null;
  }): SelectedImage => {
    const file = new File(["bytes"], "test.img", { type: options.type });
    const size = options.mediaSize ?? normalMediaSize;
    return {
      id: "test-id",
      kind: "image",
      originalFile: file,
      previewUrl: "blob:test",
      crop: options.pristine
        ? {
            mode: "original",
            zoom: 1,
            crop: { x: 0, y: 0 },
            croppedAreaPixels: options.croppedAreaPixels ?? {
              x: 0,
              y: 0,
              width: size.width,
              height: size.height
            },
            mediaSize: size
          }
        : {
            mode: "1:1",
            zoom: 1.5,
            crop: { x: 10, y: 10 },
            croppedAreaPixels: { x: 10, y: 10, width: 400, height: 400 },
            mediaSize: size
          }
    };
  };

  it("1. pristine, <= MAX_PIXELS, decodable -> returns originalFile directly", async () => {
    const image = makeImage({ type: "image/jpeg", pristine: true });
    let cropCalled = false;
    let reencodeCalled = false;

    const result = await resolveUploadFile({
      image,
      mediaSize: normalMediaSize,
      decodable,
      cropFile: async () => {
        cropCalled = true;
        return new File(["crop"], "cropped.webp");
      },
      reencode: async () => {
        reencodeCalled = true;
        return new File(["reencode"], "reencoded.webp");
      }
    });

    expect(result).toBe(image.originalFile);
    expect(cropCalled).toBe(false);
    expect(reencodeCalled).toBe(false);
  });

  it("2. pristine, <= MAX_PIXELS, undecodable -> delegates to reencode", async () => {
    const image = makeImage({ type: "image/avif", pristine: true });
    const reencodedFile = new File(["reencode"], "reencoded.webp", {
      type: "image/webp"
    });
    let reencodeCalledWith: File | null = null;

    const result = await resolveUploadFile({
      image,
      mediaSize: normalMediaSize,
      decodable,
      reencode: async file => {
        reencodeCalledWith = file;
        return reencodedFile;
      }
    });

    expect(result).toBe(reencodedFile);
    expect(reencodeCalledWith!).toBe(image.originalFile);
  });

  it("3. pristine, > MAX_PIXELS, decodable -> calls cropFile with full-frame area", async () => {
    const image = makeImage({
      type: "image/jpeg",
      pristine: true,
      mediaSize: oversizedMediaSize
    });
    const croppedFile = new File(["crop"], "downscaled.webp", {
      type: "image/webp"
    });
    let croppedArea: unknown = null;

    const result = await resolveUploadFile({
      image,
      mediaSize: oversizedMediaSize,
      decodable,
      cropFile: async (_url, area) => {
        croppedArea = area;
        return croppedFile;
      }
    });

    expect(result).toBe(croppedFile);
    expect(croppedArea).toEqual({
      x: 0,
      y: 0,
      width: oversizedMediaSize.width,
      height: oversizedMediaSize.height
    });
  });

  it("4. pristine, > MAX_PIXELS, undecodable -> delegates to reencode", async () => {
    const image = makeImage({
      type: "image/avif",
      pristine: true,
      mediaSize: oversizedMediaSize
    });
    const reencodedFile = new File(["reencode"], "reencoded.webp", {
      type: "image/webp"
    });
    let reencodeCalled = false;

    const result = await resolveUploadFile({
      image,
      mediaSize: oversizedMediaSize,
      decodable,
      reencode: async () => {
        reencodeCalled = true;
        return reencodedFile;
      }
    });

    expect(result).toBe(reencodedFile);
    expect(reencodeCalled).toBe(true);
  });

  it("5. non-pristine -> calls cropFile with croppedAreaPixels", async () => {
    const image = makeImage({ type: "image/jpeg", pristine: false });
    const croppedFile = new File(["crop"], "cropped.webp", {
      type: "image/webp"
    });
    let croppedArea: unknown = null;

    const result = await resolveUploadFile({
      image,
      mediaSize: normalMediaSize,
      decodable,
      cropFile: async (_url, area) => {
        croppedArea = area;
        return croppedFile;
      }
    });

    expect(result).toBe(croppedFile);
    expect(croppedArea).toEqual({ x: 10, y: 10, width: 400, height: 400 });
  });

  it("6. video item -> returns originalFile directly without cropping or reencoding", async () => {
    const videoOriginal = new File(["videobytes"], "video.mp4", {
      type: "video/mp4"
    });
    const videoItem: SelectedImage = {
      id: "vid-1",
      kind: "video",
      originalFile: videoOriginal,
      previewUrl: "blob:video",
      crop: {
        mode: "1:1",
        zoom: 2,
        crop: { x: 50, y: 50 },
        croppedAreaPixels: { x: 50, y: 50, width: 400, height: 400 },
        mediaSize: { width: 1280, height: 720 },
        interacted: true
      }
    };

    let cropCalled = false;
    let reencodeCalled = false;

    const result = await resolveUploadFile({
      image: videoItem,
      mediaSize: { width: 1280, height: 720 },
      decodable,
      cropFile: async () => {
        cropCalled = true;
        return new File(["crop"], "cropped.webp");
      },
      reencode: async () => {
        reencodeCalled = true;
        return new File(["reencode"], "reencoded.webp");
      }
    });

    expect(result).toBe(videoOriginal);
    expect(cropCalled).toBe(false);
    expect(reencodeCalled).toBe(false);
  });
});
