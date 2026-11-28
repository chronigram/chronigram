import { afterEach, beforeEach, describe, expect, test } from "bun:test";

import { HEIC_CONVERSION_FAILED_MESSAGE, MAX_PIXELS } from "@/shared/media";

import {
  convertHeicFile,
  createCachedLoader,
  isHeicBytes,
  isHeicFile,
  type LibheifImage,
  type LibheifModule
} from "./heic";

type CreatedCanvasRecord = {
  canvas: {
    width: number;
    height: number;
    getContext: (kind: string) => unknown;
  };
  maxWidth: number;
  maxHeight: number;
  drawCalls: Array<{ width: number; height: number }>;
};

let originalDocument: typeof globalThis.document | undefined;
let createdCanvases: CreatedCanvasRecord[] = [];

function installMockCanvasDocument() {
  originalDocument = globalThis.document;
  createdCanvases = [];

  globalThis.document = {
    createElement(tag: string) {
      if (tag !== "canvas") {
        throw new Error(`Unexpected tag: ${tag}`);
      }
      let width = 0;
      let height = 0;
      const record: CreatedCanvasRecord = {
        canvas: null as unknown as CreatedCanvasRecord["canvas"],
        maxWidth: 0,
        maxHeight: 0,
        drawCalls: []
      };

      const ctx = {
        fillStyle: "",
        imageSmoothingQuality: "low",
        fillRect: () => {},
        drawImage: (
          _source: unknown,
          _dx: number,
          _dy: number,
          dw: number,
          dh: number
        ) => {
          record.drawCalls.push({ width: dw, height: dh });
        },
        createImageData: (w: number, h: number) =>
          ({
            width: w,
            height: h,
            data: new Uint8ClampedArray(w * h * 4)
          }) as ImageData,
        putImageData: () => {}
      };

      const canvas = {
        get width() {
          return width;
        },
        set width(val: number) {
          width = val;
          if (val > record.maxWidth) record.maxWidth = val;
        },
        get height() {
          return height;
        },
        set height(val: number) {
          height = val;
          if (val > record.maxHeight) record.maxHeight = val;
        },
        getContext: (kind: string) => (kind === "2d" ? ctx : null)
      };

      record.canvas = canvas;
      createdCanvases.push(record);
      return canvas as unknown as HTMLCanvasElement;
    }
  } as unknown as Document;
}

function makeFtypBox(majorBrand: string, compatibleBrands: string[] = []) {
  const size = 16 + compatibleBrands.length * 4;
  const bytes = new Uint8Array(size);
  bytes[0] = (size >>> 24) & 0xff;
  bytes[1] = (size >>> 16) & 0xff;
  bytes[2] = (size >>> 8) & 0xff;
  bytes[3] = size & 0xff;
  const writeFourCC = (offset: number, code: string) => {
    for (let i = 0; i < 4; i++) {
      bytes[offset + i] = code.charCodeAt(i);
    }
  };
  writeFourCC(4, "ftyp");
  writeFourCC(8, majorBrand);
  compatibleBrands.forEach((brand, i) => writeFourCC(16 + i * 4, brand));
  return bytes;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("isHeicFile", () => {
  test("accepts HEIC/HEIF MIME types and case-insensitive extensions", () => {
    expect(isHeicFile({ name: "photo.bin", type: "image/heic" })).toBe(true);
    expect(isHeicFile({ name: "photo.bin", type: "image/heif" })).toBe(true);
    expect(isHeicFile({ name: "burst.bin", type: "image/heic-sequence" })).toBe(
      true
    );
    expect(isHeicFile({ name: "burst.bin", type: "image/heif-sequence" })).toBe(
      true
    );
    expect(isHeicFile({ name: "IMG_0001.HEIC", type: "" })).toBe(true);
    expect(isHeicFile({ name: "photo.heif", type: "" })).toBe(true);
    expect(
      isHeicFile({ name: "photo.HeIc", type: "application/octet-stream" })
    ).toBe(true);
  });

  test("rejects JPEG, PNG, WebP, and MP4", () => {
    expect(isHeicFile({ name: "photo.jpg", type: "image/jpeg" })).toBe(false);
    expect(isHeicFile({ name: "photo.png", type: "image/png" })).toBe(false);
    expect(isHeicFile({ name: "photo.webp", type: "image/webp" })).toBe(false);
    expect(isHeicFile({ name: "video.mp4", type: "video/mp4" })).toBe(false);
  });
});

describe("isHeicBytes", () => {
  test("matches ftyp major and compatible HEIC/HEIF brands", () => {
    expect(isHeicBytes(makeFtypBox("heic"))).toBe(true);
    expect(isHeicBytes(makeFtypBox("heix"))).toBe(true);
    expect(isHeicBytes(makeFtypBox("mif1", ["heic"]))).toBe(true);
    expect(isHeicBytes(makeFtypBox("isom", ["mp42", "hevc"]))).toBe(true);
    expect(isHeicBytes(makeFtypBox("msf1"))).toBe(true);
  });

  test("rejects JPEG, PNG, MP4, and truncated headers", () => {
    expect(isHeicBytes(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0]))).toBe(
      false
    );
    expect(
      isHeicBytes(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]))
    ).toBe(false);
    expect(isHeicBytes(makeFtypBox("isom", ["iso2", "mp42"]))).toBe(false);
    expect(isHeicBytes(new Uint8Array([0, 0, 0, 12]))).toBe(false);
  });
});

describe("convertHeicFile", () => {
  beforeEach(() => {
    installMockCanvasDocument();
  });

  afterEach(() => {
    if (originalDocument === undefined) {
      delete (globalThis as { document?: Document }).document;
    } else {
      globalThis.document = originalDocument;
    }
  });

  test("uses native decodeNative fast path without invoking loadLibheif and closes bitmap", async () => {
    let closed = false;
    let wasmLoaded = false;

    const input = new File([makeFtypBox("heic")], "IMG_1234.HEIC", {
      type: "image/heic"
    });

    const result = await convertHeicFile(input, {
      decodeNative: async () =>
        ({
          width: 1200,
          height: 900,
          close: () => {
            closed = true;
          }
        }) as unknown as ImageBitmap,
      loadLibheif: async () => {
        wasmLoaded = true;
        throw new Error("should not load wasm");
      },
      exportCanvas: async () => new Blob(["webp-bytes"], { type: "image/webp" })
    });

    expect(closed).toBe(true);
    expect(wasmLoaded).toBe(false);
    expect(result.file.name).toBe("IMG_1234.webp");
    expect(result.file.type).toBe("image/webp");
    expect(result.width).toBe(1200);
    expect(result.height).toBe(900);
    expect(createdCanvases[0]?.maxWidth).toBe(1200);
    expect(createdCanvases[0]?.maxHeight).toBe(900);
    expect(createdCanvases[0]?.canvas.width).toBe(0);
    expect(createdCanvases[0]?.canvas.height).toBe(0);
  });

  test("falls back to loadLibheif, picks primary image, clamps dimensions, frees handles, and renames output", async () => {
    const freed: string[] = [];
    const displayed: string[] = [];

    const secondaryImage: LibheifImage = {
      get_width: () => 200,
      get_height: () => 200,
      is_primary: () => false,
      display: (_data, cb) => {
        displayed.push("secondary");
        cb(_data);
      },
      free: () => {
        freed.push("secondary");
      }
    };

    // 8000 x 8000 = 64MP > MAX_PIXELS (37.7MP) so clamping must downscale.
    const primaryImage: LibheifImage = {
      get_width: () => 8000,
      get_height: () => 8000,
      is_primary: () => true,
      display: (data, cb) => {
        displayed.push("primary");
        cb(data);
      },
      free: () => {
        freed.push("primary");
      }
    };

    const mockModule: LibheifModule = {
      HeifDecoder: class {
        decode() {
          return [secondaryImage, primaryImage];
        }
      }
    };

    const input = new File([makeFtypBox("heic")], "holiday.heic", {
      type: "image/heic"
    });

    const result = await convertHeicFile(input, {
      decodeNative: async () => {
        throw new Error("unsupported native format");
      },
      loadLibheif: async () => mockModule,
      exportCanvas: async () => new Blob(["jpg-bytes"], { type: "image/jpeg" })
    });

    expect(displayed).toEqual(["primary"]);
    expect(freed).toEqual(["secondary", "primary"]);
    expect(result.file.name).toBe("holiday.jpg");
    expect(result.file.type).toBe("image/jpeg");
    expect(result.width).toBe(6144);
    expect(result.height).toBe(6144);

    const targetRecord = createdCanvases[1];
    expect(targetRecord).toBeDefined();
    expect(
      targetRecord!.maxWidth * targetRecord!.maxHeight
    ).toBeLessThanOrEqual(MAX_PIXELS);
    expect(targetRecord!.maxWidth).toBe(6144);
    expect(targetRecord!.maxHeight).toBe(6144);
    expect(createdCanvases[0]?.canvas.width).toBe(0);
    expect(targetRecord!.canvas.width).toBe(0);
  });

  test("frees libheif image handles and native heif_context on both success and failure", async () => {
    const events: string[] = [];
    const ctxHandle = { ptr: 12345 };

    const brokenImage: LibheifImage = {
      get_width: () => 400,
      get_height: () => 300,
      is_primary: () => true,
      display: (_data, cb) => {
        cb(null);
      },
      free: () => {
        events.push("image.free");
      }
    };

    const mockModule: LibheifModule = {
      heif_context_free: ctx => {
        expect(ctx).toBe(ctxHandle);
        events.push("heif_context_free");
      },
      HeifDecoder: class {
        decoder: unknown = null;
        decode() {
          this.decoder = ctxHandle;
          return [brokenImage];
        }
      }
    };

    const input = new File([makeFtypBox("heic")], "corrupt.heic", {
      type: "image/heic"
    });

    await expect(
      convertHeicFile(input, {
        decodeNative: async () => {
          throw new Error("no native decode");
        },
        loadLibheif: async () => mockModule,
        exportCanvas: async () => new Blob(["ok"], { type: "image/webp" })
      })
    ).rejects.toThrow(HEIC_CONVERSION_FAILED_MESSAGE);

    expect(events).toEqual(["image.free", "heif_context_free"]);

    // Also verify heif_context_free runs when decode() returns no images.
    const emptyEvents: string[] = [];
    const emptyCtx = { ptr: 67890 };
    const emptyModule: LibheifModule = {
      heif_context_free: ctx => {
        expect(ctx).toBe(emptyCtx);
        emptyEvents.push("heif_context_free");
      },
      HeifDecoder: class {
        decoder: unknown = null;
        decode() {
          this.decoder = emptyCtx;
          return [];
        }
      }
    };

    await expect(
      convertHeicFile(input, {
        decodeNative: async () => {
          throw new Error("no native decode");
        },
        loadLibheif: async () => emptyModule,
        exportCanvas: async () => new Blob(["ok"], { type: "image/webp" })
      })
    ).rejects.toThrow(HEIC_CONVERSION_FAILED_MESSAGE);

    expect(emptyEvents).toEqual(["heif_context_free"]);
  });

  test("maps unexpected decoder.decode() throws to HEIC_CONVERSION_FAILED_MESSAGE and frees context", async () => {
    let contextFreed = false;
    const ctxHandle = { ptr: 999 };
    const throwingModule: LibheifModule = {
      heif_context_free: ctx => {
        expect(ctx).toBe(ctxHandle);
        contextFreed = true;
      },
      HeifDecoder: class {
        decoder: unknown = null;
        decode(): LibheifImage[] {
          this.decoder = ctxHandle;
          throw new Error("wasm unreachable");
        }
      }
    };

    const input = new File([makeFtypBox("heic")], "crash.heic", {
      type: "image/heic"
    });

    await expect(
      convertHeicFile(input, {
        decodeNative: async () => {
          throw new Error("no native decode");
        },
        loadLibheif: async () => throwingModule,
        exportCanvas: async () => new Blob(["ok"], { type: "image/webp" })
      })
    ).rejects.toThrow(HEIC_CONVERSION_FAILED_MESSAGE);

    expect(contextFreed).toBe(true);
  });

  test("times out a hung display() callback, frees resources, and drains wasmQueue for subsequent decodes", async () => {
    const events: string[] = [];
    const hungCtx = { ptr: 42 };
    const hungModule: LibheifModule = {
      heif_context_free: ctx => {
        expect(ctx).toBe(hungCtx);
        events.push("heif_context_free");
      },
      HeifDecoder: class {
        decoder: unknown = null;
        decode(): LibheifImage[] {
          this.decoder = hungCtx;
          return [
            {
              get_width: () => 128,
              get_height: () => 128,
              is_primary: () => true,
              display: () => {
                // Intentionally never invoke callback (simulates unhandled WASM rejection)
              },
              free: () => {
                events.push("image.free");
              }
            }
          ];
        }
      }
    };

    const goodModule: LibheifModule = {
      HeifDecoder: class {
        decode(): LibheifImage[] {
          return [
            {
              get_width: () => 64,
              get_height: () => 64,
              is_primary: () => true,
              display: (data, cb) => cb(data),
              free: () => {}
            }
          ];
        }
      }
    };

    const badFile = new File([makeFtypBox("heic")], "hung.heic", {
      type: "image/heic"
    });
    const goodFile = new File([makeFtypBox("heic")], "after.heic", {
      type: "image/heic"
    });

    const pBad = convertHeicFile(badFile, {
      displayTimeoutMs: 25,
      decodeNative: async () => {
        throw new Error("no native decode");
      },
      loadLibheif: async () => hungModule,
      exportCanvas: async () => new Blob(["bad"], { type: "image/webp" })
    });

    const pGood = convertHeicFile(goodFile, {
      decodeNative: async () => {
        throw new Error("no native decode");
      },
      loadLibheif: async () => goodModule,
      exportCanvas: async () => new Blob(["good"], { type: "image/webp" })
    });

    await expect(pBad).rejects.toThrow(HEIC_CONVERSION_FAILED_MESSAGE);
    expect(events).toEqual(["image.free", "heif_context_free"]);

    const recovered = await pGood;
    expect(recovered.file.name).toBe("after.webp");
    expect(recovered.width).toBe(64);
    expect(recovered.height).toBe(64);
  });

  test("rejects decompression-bomb dimensions before allocating a canvas or calling display()", async () => {
    let displayCalled = false;
    let freed = false;
    let contextFreed = false;
    const ctxHandle = { ptr: 777 };

    const bombModule: LibheifModule = {
      heif_context_free: ctx => {
        expect(ctx).toBe(ctxHandle);
        contextFreed = true;
      },
      HeifDecoder: class {
        decoder: unknown = null;
        decode(): LibheifImage[] {
          this.decoder = ctxHandle;
          return [
            {
              get_width: () => 30_000,
              get_height: () => 30_000,
              is_primary: () => true,
              display: () => {
                displayCalled = true;
              },
              free: () => {
                freed = true;
              }
            }
          ];
        }
      }
    };

    const input = new File([makeFtypBox("heic")], "bomb.heic", {
      type: "image/heic"
    });

    await expect(
      convertHeicFile(input, {
        decodeNative: async () => {
          throw new Error("no native decode");
        },
        loadLibheif: async () => bombModule,
        exportCanvas: async () => new Blob(["ok"], { type: "image/webp" })
      })
    ).rejects.toThrow(HEIC_CONVERSION_FAILED_MESSAGE);

    expect(displayCalled).toBe(false);
    expect(createdCanvases).toHaveLength(0);
    expect(freed).toBe(true);
    expect(contextFreed).toBe(true);
  });

  test("exports srcCanvas directly for opaque in-bounds images without double canvas allocation", async () => {
    const opaqueModule: LibheifModule = {
      HeifDecoder: class {
        decode(): LibheifImage[] {
          return [
            {
              get_width: () => 4032,
              get_height: () => 3024,
              is_primary: () => true,
              has_alpha_channel: () => false,
              display: (data, cb) => cb(data),
              free: () => {}
            }
          ];
        }
      }
    };

    const input = new File([makeFtypBox("heic")], "iphone.heic", {
      type: "image/heic"
    });

    const out = await convertHeicFile(input, {
      decodeNative: async () => {
        throw new Error("no native decode");
      },
      loadLibheif: async () => opaqueModule,
      exportCanvas: async () => new Blob(["webp"], { type: "image/webp" })
    });

    expect(out.file.name).toBe("iphone.webp");
    expect(out.width).toBe(4032);
    expect(out.height).toBe(3024);
    expect(createdCanvases).toHaveLength(1);
    expect(createdCanvases[0]?.maxWidth).toBe(4032);
    expect(createdCanvases[0]?.maxHeight).toBe(3024);
    expect(createdCanvases[0]?.canvas.width).toBe(0);

    // Alpha images still composite onto a second target canvas.
    createdCanvases = [];
    const alphaModule: LibheifModule = {
      HeifDecoder: class {
        decode(): LibheifImage[] {
          return [
            {
              get_width: () => 1000,
              get_height: () => 1000,
              is_primary: () => true,
              has_alpha_channel: () => true,
              display: (data, cb) => cb(data),
              free: () => {}
            }
          ];
        }
      }
    };

    await convertHeicFile(input, {
      decodeNative: async () => {
        throw new Error("no native decode");
      },
      loadLibheif: async () => alphaModule,
      exportCanvas: async () => new Blob(["webp"], { type: "image/webp" })
    });

    expect(createdCanvases).toHaveLength(2);
    expect(createdCanvases[0]?.canvas.width).toBe(0);
    expect(createdCanvases[1]?.canvas.width).toBe(0);
  });

  test("retries cleanly after a failed loadLibheif without wedging cached loader", async () => {
    let attempts = 0;

    const mockModule: LibheifModule = {
      HeifDecoder: class {
        decode(): LibheifImage[] {
          return [
            {
              get_width: () => 100,
              get_height: () => 100,
              is_primary: () => true,
              display: (data, cb) => cb(data),
              free: () => {}
            }
          ];
        }
      }
    };

    const loadLibheif = createCachedLoader<LibheifModule>(async () => {
      attempts += 1;
      if (attempts === 1) {
        throw new Error("transient network error");
      }
      return mockModule;
    });

    const input = new File([makeFtypBox("heic")], "retry.heic", {
      type: "image/heic"
    });
    const opts = {
      decodeNative: async () => {
        throw new Error("no native");
      },
      loadLibheif,
      exportCanvas: async () => new Blob(["webp"], { type: "image/webp" })
    };

    await expect(convertHeicFile(input, opts)).rejects.toThrow(
      HEIC_CONVERSION_FAILED_MESSAGE
    );
    expect(attempts).toBe(1);

    const second = await convertHeicFile(input, opts);
    expect(second.file.name).toBe("retry.webp");
    expect(attempts).toBe(2);

    const third = await convertHeicFile(input, opts);
    expect(third.file.name).toBe("retry.webp");
    expect(attempts).toBe(2);
  });

  test("serializes concurrent WASM decodes (max active = 1) and skips aborted queued work", async () => {
    let active = 0;
    let maxActive = 0;
    const startedNames: string[] = [];
    const gates: Array<ReturnType<typeof deferred<void>>> = [];

    const makeModule = (label: string): LibheifModule => ({
      HeifDecoder: class {
        decode(): LibheifImage[] {
          return [
            {
              get_width: () => 64,
              get_height: () => 64,
              is_primary: () => true,
              display: (data, cb) => {
                active += 1;
                maxActive = Math.max(maxActive, active);
                startedNames.push(label);
                const gate = deferred<void>();
                gates.push(gate);
                void gate.promise.then(() => {
                  active -= 1;
                  cb(data);
                });
              },
              free: () => {}
            }
          ];
        }
      }
    });

    const f1 = new File([makeFtypBox("heic")], "first.heic", {
      type: "image/heic"
    });
    const f2 = new File([makeFtypBox("heic")], "second.heic", {
      type: "image/heic"
    });
    const f3 = new File([makeFtypBox("heic")], "third.heic", {
      type: "image/heic"
    });

    const abortSecond = new AbortController();

    const p1 = convertHeicFile(f1, {
      decodeNative: async () => {
        throw new Error("no native");
      },
      loadLibheif: async () => makeModule("first"),
      exportCanvas: async () => new Blob(["1"], { type: "image/webp" })
    });

    const p2 = convertHeicFile(f2, {
      signal: abortSecond.signal,
      decodeNative: async () => {
        throw new Error("no native");
      },
      loadLibheif: async () => makeModule("second"),
      exportCanvas: async () => new Blob(["2"], { type: "image/webp" })
    });

    const p3 = convertHeicFile(f3, {
      decodeNative: async () => {
        throw new Error("no native");
      },
      loadLibheif: async () => makeModule("third"),
      exportCanvas: async () => new Blob(["3"], { type: "image/webp" })
    });

    // Wait for first decode to enter display().
    await new Promise(resolve => setTimeout(resolve, 10));
    expect(startedNames).toEqual(["first"]);
    expect(maxActive).toBe(1);

    // Abort the second queued file before the first finishes.
    abortSecond.abort();
    await expect(p2).rejects.toMatchObject({ name: "AbortError" });

    // Release first decode; third should run next while second is skipped.
    gates[0]?.resolve();
    const res1 = await p1;
    expect(res1.file.name).toBe("first.webp");

    await new Promise(resolve => setTimeout(resolve, 10));
    expect(startedNames).toEqual(["first", "third"]);
    expect(maxActive).toBe(1);

    gates[1]?.resolve();
    const res3 = await p3;
    expect(res3.file.name).toBe("third.webp");
    expect(maxActive).toBe(1);
  });

  test("rejects non-HEIC bytes after native decode failure without invoking loadLibheif", async () => {
    let wasmLoaded = false;
    const fakeHeic = new File(
      [new TextEncoder().encode("not a heic")],
      "fake.heic",
      {
        type: "image/heic"
      }
    );

    await expect(
      convertHeicFile(fakeHeic, {
        decodeNative: async () => {
          throw new Error("no native decode");
        },
        loadLibheif: async () => {
          wasmLoaded = true;
          throw new Error("should not load wasm");
        },
        exportCanvas: async () => new Blob(["ok"], { type: "image/webp" })
      })
    ).rejects.toThrow(HEIC_CONVERSION_FAILED_MESSAGE);

    expect(wasmLoaded).toBe(false);
  });

  test("real libheif-js ESM bundle smoke test decodes and cleans up a malformed HEIC buffer", async () => {
    const ftyp = makeFtypBox("heic", ["mif1"]);
    const malformed = new Uint8Array(ftyp.length + 16);
    malformed.set(ftyp, 0);
    malformed.set([0, 0, 0, 16, 0x6d, 0x65, 0x74, 0x61], ftyp.length);

    const input = new File([malformed], "malformed.heic", {
      type: "image/heic"
    });

    let decoderLoaded = false;

    await expect(
      convertHeicFile(input, {
        decodeNative: async () => {
          throw new Error("no native decode");
        },
        loadLibheif: async () => {
          const modulePath = [
            "..",
            "..",
            "..",
            "..",
            "..",
            "node_modules",
            "libheif-js",
            "libheif-wasm",
            "libheif-bundle.mjs"
          ].join("/");
          const mod = (await import(/* @vite-ignore */ modulePath)) as {
            default?: unknown;
          };
          const candidate = mod.default ?? mod;
          const resolved =
            typeof candidate === "function"
              ? await (
                  candidate as () => Promise<LibheifModule> | LibheifModule
                )()
              : (candidate as LibheifModule);

          if (typeof resolved?.HeifDecoder !== "function") {
            throw new Error("libheif bundle did not expose HeifDecoder");
          }
          decoderLoaded = true;
          return resolved;
        },
        exportCanvas: async () => new Blob(["ok"], { type: "image/webp" })
      })
    ).rejects.toThrow(HEIC_CONVERSION_FAILED_MESSAGE);

    expect(decoderLoaded).toBe(true);
  });
});
