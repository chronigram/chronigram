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

  it("relabels typeless files as video/mp4 when creating object URL", async () => {
    const file = new File(["videobytes"], "clip.mp4", { type: "" });
    const originalCreateObjectURL = URL.createObjectURL;
    let createdBlob: Blob | undefined;
    URL.createObjectURL = (blob: Blob | MediaSource) => {
      if (blob instanceof Blob) {
        createdBlob = blob;
      }
      return originalCreateObjectURL(blob);
    };

    try {
      await captureVideoPoster(file, {
        timeoutMs: 10,
        createVideoElement: () => {
          const video = document.createElement("video");
          return video;
        }
      });

      expect(createdBlob?.type).toBe("video/mp4");
    } finally {
      URL.createObjectURL = originalCreateObjectURL;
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

  it("retries draw and succeeds when frame arrives within retry budget", async () => {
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
    for (let i = 3; i < validImageData.length; i += 4) {
      validImageData[i] = 255;
    }

    let getImageDataCalls = 0;
    const mockCanvas = {
      width: 0,
      height: 0,
      getContext: () => ({
        drawImage: () => {},
        getImageData: () => {
          getImageDataCalls++;
          // First 2 calls return all-zero RGBA (simulating Android Gecko paint latency)
          if (getImageDataCalls <= 2) {
            return { data: new Uint8ClampedArray(640 * 480 * 4) };
          }
          return { data: validImageData };
        }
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
      timeoutMs: 1000,
      createVideoElement: () => {
        setTimeout(() => {
          mockVideo.onloadedmetadata?.(new Event("loadedmetadata"));
          setTimeout(() => {
            mockVideo.onseeked?.(new Event("seeked"));
          }, 5);
        }, 5);
        return mockVideo;
      },
      createCanvasElement: () => mockCanvas
    });

    const result = await promise;
    expect(result.poster).not.toBeNull();
    expect(result.poster?.type).toBe("image/webp");
    expect(result.poster?.name).toBe("clip.webp");
    expect(getImageDataCalls).toBe(3);
  });

  it("returns null when frame never arrives and exceeds retry budget", async () => {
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

    let getImageDataCalls = 0;
    const mockCanvas = {
      width: 0,
      height: 0,
      getContext: () => ({
        drawImage: () => {},
        getImageData: () => {
          getImageDataCalls++;
          return { data: new Uint8ClampedArray(640 * 480 * 4) };
        }
      }),
      toBlob: (_cb: any) => {}
    } as unknown as HTMLCanvasElement;

    const promise = captureVideoPoster(file, {
      timeoutMs: 1500,
      createVideoElement: () => {
        setTimeout(() => {
          mockVideo.onloadedmetadata?.(new Event("loadedmetadata"));
          setTimeout(() => {
            mockVideo.onseeked?.(new Event("seeked"));
          }, 5);
        }, 5);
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
    // Exactly 6 attempts made before exhausting budget
    expect(getImageDataCalls).toBe(6);
  });

  it("pins wait to requestVideoFrameCallback when supported on video element", async () => {
    const file = new File(["videobytes"], "clip.mp4", { type: "video/mp4" });

    let rvfcCallCount = 0;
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
      load: () => {},
      requestVideoFrameCallback: (cb: (now: number, metadata: any) => void) => {
        rvfcCallCount++;
        const timer = setTimeout(() => cb(Date.now(), {}), 5);
        return timer as any;
      },
      cancelVideoFrameCallback: (handle: any) => {
        clearTimeout(handle);
      }
    } as unknown as HTMLVideoElement;

    const validImageData = new Uint8ClampedArray(640 * 480 * 4);
    for (let i = 3; i < validImageData.length; i += 4) {
      validImageData[i] = 255;
    }

    let getImageDataCalls = 0;
    const mockCanvas = {
      width: 0,
      height: 0,
      getContext: () => ({
        drawImage: () => {},
        getImageData: () => {
          getImageDataCalls++;
          if (getImageDataCalls === 1) {
            return { data: new Uint8ClampedArray(640 * 480 * 4) };
          }
          return { data: validImageData };
        }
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
      timeoutMs: 1000,
      createVideoElement: () => {
        setTimeout(() => {
          mockVideo.onloadedmetadata?.(new Event("loadedmetadata"));
          setTimeout(() => {
            mockVideo.onseeked?.(new Event("seeked"));
          }, 5);
        }, 5);
        return mockVideo;
      },
      createCanvasElement: () => mockCanvas
    });

    const result = await promise;
    expect(result.poster).not.toBeNull();
    expect(rvfcCallCount).toBe(1);
    expect(getImageDataCalls).toBe(2);
  });

  it("falls back to timer when requestVideoFrameCallback never fires", async () => {
    const file = new File(["videobytes"], "clip.mp4", { type: "video/mp4" });

    let rvfcCallCount = 0;
    let rvfcCancelCount = 0;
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
      load: () => {},
      requestVideoFrameCallback: () => {
        rvfcCallCount++;
        // Never invokes callback (simulating frame already presented prior to registration)
        return 999 as any;
      },
      cancelVideoFrameCallback: () => {
        rvfcCancelCount++;
      }
    } as unknown as HTMLVideoElement;

    const validImageData = new Uint8ClampedArray(640 * 480 * 4);
    for (let i = 3; i < validImageData.length; i += 4) {
      validImageData[i] = 255;
    }

    let getImageDataCalls = 0;
    const mockCanvas = {
      width: 0,
      height: 0,
      getContext: () => ({
        drawImage: () => {},
        getImageData: () => {
          getImageDataCalls++;
          if (getImageDataCalls === 1) {
            return { data: new Uint8ClampedArray(640 * 480 * 4) };
          }
          return { data: validImageData };
        }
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
      timeoutMs: 1000,
      rvfcTimeoutMs: 20,
      createVideoElement: () => {
        setTimeout(() => {
          mockVideo.onloadedmetadata?.(new Event("loadedmetadata"));
          setTimeout(() => {
            mockVideo.onseeked?.(new Event("seeked"));
          }, 5);
        }, 5);
        return mockVideo;
      },
      createCanvasElement: () => mockCanvas
    });

    const result = await promise;
    expect(result.poster).not.toBeNull();
    expect(rvfcCallCount).toBe(1);
    expect(rvfcCancelCount).toBe(1);
    expect(getImageDataCalls).toBe(2);
  });

  it("falls back to requestAnimationFrame when requestVideoFrameCallback is not available", async () => {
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
    for (let i = 3; i < validImageData.length; i += 4) {
      validImageData[i] = 255;
    }

    let getImageDataCalls = 0;
    const mockCanvas = {
      width: 0,
      height: 0,
      getContext: () => ({
        drawImage: () => {},
        getImageData: () => {
          getImageDataCalls++;
          if (getImageDataCalls === 1) {
            return { data: new Uint8ClampedArray(640 * 480 * 4) };
          }
          return { data: validImageData };
        }
      }),
      toBlob: (cb: (blob: Blob | null) => void, type?: string) => {
        if (type === "image/webp") {
          cb(new Blob(["webpbytes"], { type: "image/webp" }));
        } else {
          cb(null);
        }
      }
    } as unknown as HTMLCanvasElement;

    let rafCalls = 0;
    const origRaf = globalThis.requestAnimationFrame;
    globalThis.requestAnimationFrame = ((cb: () => void) => {
      rafCalls++;
      return setTimeout(cb, 5) as unknown as number;
    }) as any;

    try {
      const promise = captureVideoPoster(file, {
        timeoutMs: 1000,
        createVideoElement: () => {
          setTimeout(() => {
            mockVideo.onloadedmetadata?.(new Event("loadedmetadata"));
            setTimeout(() => {
              mockVideo.onseeked?.(new Event("seeked"));
            }, 5);
          }, 5);
          return mockVideo;
        },
        createCanvasElement: () => mockCanvas
      });

      const result = await promise;
      expect(result.poster).not.toBeNull();
      expect(rafCalls).toBe(1);
      expect(getImageDataCalls).toBe(2);
    } finally {
      globalThis.requestAnimationFrame = origRaf;
    }
  });

  it("supports requestAnimationFrame passed via options DI seam", async () => {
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
    for (let i = 3; i < validImageData.length; i += 4) {
      validImageData[i] = 255;
    }

    let getImageDataCalls = 0;
    const mockCanvas = {
      width: 0,
      height: 0,
      getContext: () => ({
        drawImage: () => {},
        getImageData: () => {
          getImageDataCalls++;
          if (getImageDataCalls === 1) {
            return { data: new Uint8ClampedArray(640 * 480 * 4) };
          }
          return { data: validImageData };
        }
      }),
      toBlob: (cb: (blob: Blob | null) => void, type?: string) => {
        if (type === "image/webp") {
          cb(new Blob(["webpbytes"], { type: "image/webp" }));
        } else {
          cb(null);
        }
      }
    } as unknown as HTMLCanvasElement;

    let diRafCalls = 0;
    const promise = captureVideoPoster(file, {
      timeoutMs: 1000,
      requestAnimationFrame: cb => {
        diRafCalls++;
        setTimeout(cb, 5);
      },
      createVideoElement: () => {
        setTimeout(() => {
          mockVideo.onloadedmetadata?.(new Event("loadedmetadata"));
          setTimeout(() => {
            mockVideo.onseeked?.(new Event("seeked"));
          }, 5);
        }, 5);
        return mockVideo;
      },
      createCanvasElement: () => mockCanvas
    });

    const result = await promise;
    expect(result.poster).not.toBeNull();
    expect(diRafCalls).toBe(1);
    expect(getImageDataCalls).toBe(2);
  });

  it("captures poster when playback is kicked on blank attempt 0 and pauses immediately on first frame", async () => {
    const file = new File(["videobytes"], "clip.mp4", { type: "video/mp4" });

    let playCalled = false;
    let pauseCalled = false;
    let paintSignalFired = false;
    let isPaused = true;

    const mockVideo = {
      muted: false,
      playsInline: false,
      preload: "",
      src: "",
      duration: 6,
      currentTime: 1,
      videoWidth: 640,
      videoHeight: 480,
      get paused() {
        return isPaused;
      },
      readyState: 4,
      onloadedmetadata: null as any,
      onseeked: null as any,
      onerror: null as any,
      removeAttribute: () => {},
      load: () => {},
      play: () => {
        playCalled = true;
        isPaused = false;
        return Promise.resolve();
      },
      pause: () => {
        pauseCalled = true;
        isPaused = true;
      },
      requestVideoFrameCallback: (cb: (now: number, metadata: any) => void) => {
        if (!playCalled) {
          return 1 as any;
        }
        const timer = setTimeout(() => {
          paintSignalFired = true;
          cb(Date.now(), {});
        }, 5);
        return timer as any;
      },
      cancelVideoFrameCallback: (handle: any) => {
        clearTimeout(handle);
      }
    } as unknown as HTMLVideoElement;

    const validImageData = new Uint8ClampedArray(640 * 480 * 4);
    for (let i = 3; i < validImageData.length; i += 4) {
      validImageData[i] = 255;
    }

    let getImageDataCalls = 0;
    const mockCanvas = {
      width: 0,
      height: 0,
      getContext: () => ({
        drawImage: () => {},
        getImageData: () => {
          getImageDataCalls++;
          if (!playCalled || !paintSignalFired) {
            return { data: new Uint8ClampedArray(640 * 480 * 4) };
          }
          return { data: validImageData };
        }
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
      timeoutMs: 1000,
      createVideoElement: () => {
        setTimeout(() => {
          mockVideo.onloadedmetadata?.(new Event("loadedmetadata"));
          setTimeout(() => {
            mockVideo.onseeked?.(new Event("seeked"));
          }, 5);
        }, 5);
        return mockVideo;
      },
      createCanvasElement: () => mockCanvas
    });

    const result = await promise;
    expect(result.poster).not.toBeNull();
    expect(result.poster?.type).toBe("image/webp");
    expect(playCalled).toBe(true);
    expect(pauseCalled).toBe(true);
    expect(mockVideo.paused).toBe(true);
    expect(getImageDataCalls).toBe(2);
  });

  it("never-paints mock: terminates promptly via playback safety cap and pauses playback", async () => {
    const file = new File(["videobytes"], "clip.mp4", { type: "video/mp4" });

    let playCalled = false;
    let pauseCalled = false;
    let isPaused = true;

    const mockVideo = {
      muted: false,
      playsInline: false,
      preload: "",
      src: "",
      duration: 6,
      currentTime: 1,
      videoWidth: 640,
      videoHeight: 480,
      get paused() {
        return isPaused;
      },
      readyState: 4,
      onloadedmetadata: null as any,
      onseeked: null as any,
      onerror: null as any,
      removeAttribute: () => {},
      load: () => {},
      play: () => {
        playCalled = true;
        isPaused = false;
        return Promise.resolve();
      },
      pause: () => {
        pauseCalled = true;
        isPaused = true;
      },
      requestVideoFrameCallback: (cb: (now: number, metadata: any) => void) => {
        const timer = setTimeout(() => {
          cb(Date.now(), {});
        }, 10);
        return timer as any;
      },
      cancelVideoFrameCallback: (handle: any) => {
        clearTimeout(handle);
      }
    } as unknown as HTMLVideoElement;

    let getImageDataCalls = 0;
    const mockCanvas = {
      width: 0,
      height: 0,
      getContext: () => ({
        drawImage: () => {},
        getImageData: () => {
          getImageDataCalls++;
          return { data: new Uint8ClampedArray(640 * 480 * 4) };
        }
      }),
      toBlob: (_cb: any) => {}
    } as unknown as HTMLCanvasElement;

    const startTime = Date.now();
    const promise = captureVideoPoster(file, {
      timeoutMs: 8000,
      playWallCapMs: 60,
      createVideoElement: () => {
        setTimeout(() => {
          mockVideo.onloadedmetadata?.(new Event("loadedmetadata"));
          setTimeout(() => {
            mockVideo.onseeked?.(new Event("seeked"));
          }, 5);
        }, 5);
        return mockVideo;
      },
      createCanvasElement: () => mockCanvas
    });

    const result = await promise;
    const elapsed = Date.now() - startTime;

    expect(result.poster).toBeNull();
    expect(result.meta).toEqual({
      width: 640,
      height: 480,
      duration: 6
    });
    expect(playCalled).toBe(true);
    expect(pauseCalled).toBe(true);
    expect(mockVideo.paused).toBe(true);
    expect(elapsed).toBeLessThan(2000);
  });

  it("caps playback when currentTime advances more than 1s past seek target while still blank", async () => {
    const file = new File(["videobytes"], "clip.mp4", { type: "video/mp4" });

    let playCalled = false;
    let pauseCalled = false;
    let isPaused = true;

    const mockVideo = {
      muted: false,
      playsInline: false,
      preload: "",
      src: "",
      duration: 6,
      currentTime: 1,
      videoWidth: 640,
      videoHeight: 480,
      get paused() {
        return isPaused;
      },
      readyState: 4,
      onloadedmetadata: null as any,
      onseeked: null as any,
      onerror: null as any,
      removeAttribute: () => {},
      load: () => {},
      play: () => {
        playCalled = true;
        isPaused = false;
        return Promise.resolve();
      },
      pause: () => {
        pauseCalled = true;
        isPaused = true;
      },
      requestVideoFrameCallback: (cb: (now: number, metadata: any) => void) => {
        const timer = setTimeout(() => {
          mockVideo.currentTime = 2.5;
          cb(Date.now(), {});
        }, 5);
        return timer as any;
      },
      cancelVideoFrameCallback: (handle: any) => {
        clearTimeout(handle);
      }
    } as unknown as HTMLVideoElement;

    let getImageDataCalls = 0;
    const mockCanvas = {
      width: 0,
      height: 0,
      getContext: () => ({
        drawImage: () => {},
        getImageData: () => {
          getImageDataCalls++;
          return { data: new Uint8ClampedArray(640 * 480 * 4) };
        }
      }),
      toBlob: (_cb: any) => {}
    } as unknown as HTMLCanvasElement;

    const promise = captureVideoPoster(file, {
      timeoutMs: 5000,
      createVideoElement: () => {
        setTimeout(() => {
          mockVideo.onloadedmetadata?.(new Event("loadedmetadata"));
          setTimeout(() => {
            mockVideo.onseeked?.(new Event("seeked"));
          }, 5);
        }, 5);
        return mockVideo;
      },
      createCanvasElement: () => mockCanvas
    });

    const result = await promise;
    expect(result.poster).toBeNull();
    expect(playCalled).toBe(true);
    expect(pauseCalled).toBe(true);
    expect(mockVideo.paused).toBe(true);
    expect(getImageDataCalls).toBe(2);
  });

  it("uses wasmFallback when native capture returns blank", async () => {
    const file = new File(["videobytes"], "clip.mp4", { type: "video/mp4" });
    const fallbackPoster = new File(["poster"], "clip.webp", {
      type: "image/webp"
    });
    let fallbackDuration: number | undefined;
    let fallbackCalled = false;

    const mockVideo = {
      muted: false,
      playsInline: false,
      preload: "",
      src: "",
      duration: 12,
      currentTime: 0,
      videoWidth: 1080,
      videoHeight: 1920,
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
          data: new Uint8ClampedArray(1080 * 1920 * 4)
        })
      }),
      toBlob: (_cb: any) => {}
    } as unknown as HTMLCanvasElement;

    const result = await captureVideoPoster(file, {
      timeoutMs: 500,
      createVideoElement: () => {
        setTimeout(() => {
          mockVideo.onloadedmetadata?.(new Event("loadedmetadata"));
          setTimeout(() => {
            mockVideo.onseeked?.(new Event("seeked"));
          }, 5);
        }, 5);
        return mockVideo;
      },
      createCanvasElement: () => mockCanvas,
      wasmFallback: async (_f, duration) => {
        fallbackCalled = true;
        fallbackDuration = duration;
        return {
          poster: fallbackPoster,
          meta: { width: 1080, height: 1920, duration: 12 }
        };
      }
    });

    expect(fallbackCalled).toBe(true);
    expect(fallbackDuration).toBe(12);
    expect(result.poster).toBe(fallbackPoster);
    expect(result.meta).toEqual({ width: 1080, height: 1920, duration: 12 });
  });

  it("does not invoke wasmFallback when native capture succeeds", async () => {
    const file = new File(["videobytes"], "clip.mp4", { type: "video/mp4" });
    let fallbackCalled = false;

    const validImageData = new Uint8ClampedArray(640 * 480 * 4);
    for (let i = 3; i < validImageData.length; i += 4) {
      validImageData[i] = 255;
    }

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

    const mockCanvas = {
      width: 0,
      height: 0,
      getContext: () => ({
        drawImage: () => {},
        getImageData: () => ({ data: validImageData })
      }),
      toDataURL: () => "data:image/webp;base64,AA==",
      toBlob: (cb: any, type: string) => {
        cb(new Blob(["webpdata"], { type: type || "image/webp" }));
      }
    } as unknown as HTMLCanvasElement;

    const result = await captureVideoPoster(file, {
      timeoutMs: 500,
      createVideoElement: () => {
        setTimeout(() => {
          mockVideo.onloadedmetadata?.(new Event("loadedmetadata"));
          setTimeout(() => {
            mockVideo.onseeked?.(new Event("seeked"));
          }, 5);
        }, 5);
        return mockVideo;
      },
      createCanvasElement: () => mockCanvas,
      wasmFallback: async () => {
        fallbackCalled = true;
        return { poster: null, meta: null };
      }
    });

    expect(fallbackCalled).toBe(false);
    expect(result.poster).not.toBeNull();
  });

  it("degrades cleanly to null poster when wasmFallback throws", async () => {
    const file = new File(["videobytes"], "clip.mp4", { type: "video/mp4" });
    const mockVideo = {
      muted: false,
      playsInline: false,
      preload: "",
      src: "",
      duration: 8,
      currentTime: 0,
      videoWidth: 640,
      videoHeight: 480,
      onloadedmetadata: null as any,
      onseeked: null as any,
      onerror: null as any,
      removeAttribute: () => {},
      load: () => {}
    } as unknown as HTMLVideoElement;

    const result = await captureVideoPoster(file, {
      timeoutMs: 500,
      createVideoElement: () => {
        setTimeout(() => {
          mockVideo.onerror?.(new Event("error"));
        }, 5);
        return mockVideo;
      },
      wasmFallback: async () => {
        throw new Error("wasm decode failed");
      }
    });

    expect(result.poster).toBeNull();
    expect(result.meta).toBeNull();
  });
});
