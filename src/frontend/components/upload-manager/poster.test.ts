import { describe, expect, it } from "bun:test";

import {
  calculatePosterSeekTime,
  captureVideoPoster,
  isBlankFrame
} from "./poster";

describe("calculatePosterSeekTime", () => {
  it("returns 0 for negative, 0, or non-finite duration", () => {
    expect(calculatePosterSeekTime(0)).toBe(0);
    expect(calculatePosterSeekTime(-5)).toBe(0);
    expect(calculatePosterSeekTime(NaN)).toBe(0);
    expect(calculatePosterSeekTime(Infinity)).toBe(0);
  });

  it("seeks to duration / 2 when duration is under 2 seconds", () => {
    expect(calculatePosterSeekTime(0.5)).toBe(0.25);
    expect(calculatePosterSeekTime(1)).toBe(0.5);
    expect(calculatePosterSeekTime(1.8)).toBe(0.9);
  });

  it("caps seek time at 1 second when duration is 2 seconds or longer", () => {
    expect(calculatePosterSeekTime(2)).toBe(1);
    expect(calculatePosterSeekTime(5)).toBe(1);
    expect(calculatePosterSeekTime(60)).toBe(1);
  });
});

describe("isBlankFrame", () => {
  it("returns true when data has 0 pixels", () => {
    expect(isBlankFrame({ data: [] })).toBe(true);
  });

  it("returns true when all sampled alpha values are 0 (Firefox Android case)", () => {
    // 10 pixels of RGBA with alpha = 0
    const data = new Uint8ClampedArray(40);
    for (let i = 0; i < 40; i += 4) {
      data[i] = 120; // R
      data[i + 1] = 120; // G
      data[i + 2] = 120; // B
      data[i + 3] = 0; // A
    }
    expect(isBlankFrame({ data })).toBe(true);
  });

  it("returns false when any sampled pixel has non-zero alpha", () => {
    const data = new Uint8ClampedArray(40);
    for (let i = 0; i < 40; i += 4) {
      data[i] = 255;
      data[i + 1] = 255;
      data[i + 2] = 255;
      data[i + 3] = 255; // Solid opaque
    }
    expect(isBlankFrame({ data })).toBe(false);
  });

  it("samples across large pixel buffers", () => {
    // 2000 pixels (8000 bytes)
    const data = new Uint8ClampedArray(8000);
    expect(isBlankFrame({ data })).toBe(true);

    // Set one alpha in the middle
    data[4003] = 255;
    expect(isBlankFrame({ data })).toBe(false);
  });
});

describe("captureVideoPoster", () => {
  it("always revokes object URL even on timeout or error", async () => {
    const file = new File(["videobytes"], "clip.mp4", { type: "video/mp4" });
    const originalRevoke = URL.revokeObjectURL;
    let revokedUrl: string | null = null;
    URL.revokeObjectURL = (url: string) => {
      revokedUrl = url;
      originalRevoke(url);
    };

    try {
      const result = await captureVideoPoster(file, {
        timeoutMs: 10,
        createVideoElement: () => {
          const video = document.createElement("video");
          // Never fires loadedmetadata
          return video;
        }
      });

      expect(result.poster).toBeNull();
      expect(result.meta).toBeNull();
      expect(revokedUrl ?? "").toStartWith("blob:");
    } finally {
      URL.revokeObjectURL = originalRevoke;
    }
  });

  it("returns null when canvas imageData is detected as blank", async () => {
    const file = new File(["videobytes"], "clip.mp4", { type: "video/mp4" });

    const mockVideo = {
      muted: false,
      playsInline: false,
      preload: "",
      src: "",
      duration: 10,
      currentTime: 0,
      videoWidth: 640,
      videoHeight: 480,
      onloadedmetadata: null as any,
      onseeked: null as any,
      onerror: null as any,
      removeAttribute: () => {},
      load: () => {}
    } as unknown as HTMLVideoElement;

    const mockCanvas = {
      width: 0,
      height: 0,
      getContext: () => ({
        drawImage: () => {},
        getImageData: () => ({
          data: new Uint8ClampedArray(640 * 480 * 4) // All zeros = blank
        })
      }),
      toBlob: (_cb: any) => {}
    } as unknown as HTMLCanvasElement;

    const promise = captureVideoPoster(file, {
      timeoutMs: 500,
      createVideoElement: () => {
        setTimeout(() => {
          mockVideo.onloadedmetadata?.(new Event("loadedmetadata"));
          setTimeout(() => {
            mockVideo.onseeked?.(new Event("seeked"));
          }, 10);
        }, 10);
        return mockVideo;
      },
      createCanvasElement: () => mockCanvas
    });

    const result = await promise;
    expect(result.poster).toBeNull();
    expect(result.meta).toEqual({
      width: 640,
      height: 480,
      duration: 10
    });
  });

  it("successfully returns a WebP poster File when video and canvas produce valid frame", async () => {
    const file = new File(["videobytes"], "clip.mp4", { type: "video/mp4" });

    const mockVideo = {
      muted: false,
      playsInline: false,
      preload: "",
      src: "",
      duration: 6,
      currentTime: 0,
      videoWidth: 640,
      videoHeight: 480,
      onloadedmetadata: null as any,
      onseeked: null as any,
      onerror: null as any,
      removeAttribute: () => {},
      load: () => {}
    } as unknown as HTMLVideoElement;

    const validImageData = new Uint8ClampedArray(640 * 480 * 4);
    // Fill with non-zero alpha
    for (let i = 3; i < validImageData.length; i += 4) {
      validImageData[i] = 255;
    }

    const mockCanvas = {
      width: 0,
      height: 0,
      getContext: () => ({
        drawImage: () => {},
        getImageData: () => ({
          data: validImageData
        })
      }),
      toBlob: (cb: (blob: Blob | null) => void, type?: string) => {
        if (type === "image/webp") {
          cb(new Blob(["webpbytes"], { type: "image/webp" }));
        } else {
          cb(null);
        }
      }
    } as unknown as HTMLCanvasElement;

    const promise = captureVideoPoster(file, {
      timeoutMs: 500,
      createVideoElement: () => {
        setTimeout(() => {
          mockVideo.onloadedmetadata?.(new Event("loadedmetadata"));
          // Seek time should have been set to min(1, 6/2) = 1
          expect(mockVideo.currentTime).toBe(1);
          setTimeout(() => {
            mockVideo.onseeked?.(new Event("seeked"));
          }, 10);
        }, 10);
        return mockVideo;
      },
      createCanvasElement: () => mockCanvas
    });

    const result = await promise;
    expect(result.poster).not.toBeNull();
    expect(result.poster?.type).toBe("image/webp");
    expect(result.poster?.name).toBe("clip.webp");
    expect(result.meta).toEqual({
      width: 640,
      height: 480,
      duration: 6
    });
  });
});
