import { describe, expect, it } from "bun:test";

import {
  canvasToBlob,
  exportCanvasBlob,
  fileNameForBlobType,
  isBlankFrame,
  supportsWebpEncode,
  WEBP_MAX_EDGE
} from "./canvas";

describe("canvas lib", () => {
  describe("constants", () => {
    it("defines WEBP_MAX_EDGE as 16383", () => {
      expect(WEBP_MAX_EDGE).toBe(16383);
    });

    it("evaluates supportsWebpEncode in test environment", () => {
      expect(typeof supportsWebpEncode()).toBe("boolean");
    });
  });

  describe("fileNameForBlobType", () => {
    it("maps webp, jpeg, and png types correctly", () => {
      expect(fileNameForBlobType("photo.jpg", "image/webp")).toBe("photo.webp");
      expect(fileNameForBlobType("photo.png", "image/jpeg")).toBe("photo.jpg");
      expect(fileNameForBlobType("photo.webp", "image/png")).toBe("photo.png");
    });

    it("handles names with multiple dots", () => {
      expect(fileNameForBlobType("my.cool.video.mp4", "image/webp")).toBe(
        "my.cool.video.webp"
      );
    });

    it("handles extensionless names", () => {
      expect(fileNameForBlobType("vacation", "image/webp")).toBe(
        "vacation.webp"
      );
    });

    it("strips path prefixes safely", () => {
      expect(fileNameForBlobType("/uploads/path/clip.mov", "image/webp")).toBe(
        "clip.webp"
      );
    });
  });

  describe("isBlankFrame", () => {
    it("returns true when pixel data is empty", () => {
      expect(isBlankFrame({ data: [] })).toBe(true);
    });

    it("returns true when all sampled alpha values are 0", () => {
      const data = new Uint8ClampedArray(40);
      for (let i = 0; i < 40; i += 4) {
        data[i] = 100;
        data[i + 1] = 100;
        data[i + 2] = 100;
        data[i + 3] = 0;
      }
      expect(isBlankFrame({ data })).toBe(true);
    });

    it("returns false when any sampled pixel has non-zero alpha", () => {
      const data = new Uint8ClampedArray(40);
      for (let i = 0; i < 40; i += 4) {
        data[i] = 200;
        data[i + 1] = 200;
        data[i + 2] = 200;
        data[i + 3] = 255;
      }
      expect(isBlankFrame({ data })).toBe(false);
    });

    it("samples across large pixel buffers", () => {
      const data = new Uint8ClampedArray(8000);
      expect(isBlankFrame({ data })).toBe(true);
      data[4003] = 255;
      expect(isBlankFrame({ data })).toBe(false);
    });
  });

  describe("canvasToBlob", () => {
    it("resolves blob from canvas.toBlob", async () => {
      const expectedBlob = new Blob(["test"], { type: "image/webp" });
      const mockCanvas = {
        toBlob: (cb: (blob: Blob | null) => void) => cb(expectedBlob)
      } as unknown as HTMLCanvasElement;

      const blob = await canvasToBlob(mockCanvas, "image/webp", 0.9);
      expect(blob).toBe(expectedBlob);
    });

    it("returns null when canvas.toBlob throws an error", async () => {
      const mockCanvas = {
        toBlob: () => {
          throw new Error("SecurityError: tainted canvas");
        }
      } as unknown as HTMLCanvasElement;

      const blob = await canvasToBlob(mockCanvas, "image/webp", 0.9);
      expect(blob).toBeNull();
    });
  });

  describe("exportCanvasBlob", () => {
    it("returns WebP blob when supported and size is within limit", async () => {
      const webpBlob = new Blob(["webp-content"], { type: "image/webp" });
      const mockCanvas = {
        toBlob: (
          cb: (blob: Blob | null) => void,
          type?: string,
          quality?: number
        ) => {
          if (type === "image/webp" && quality === 0.9) {
            cb(webpBlob);
          } else {
            cb(null);
          }
        }
      } as unknown as HTMLCanvasElement;

      const result = await exportCanvasBlob(mockCanvas, 1024);
      expect(result).toBe(webpBlob);
    });

    it("steps down quality ladder if high quality WebP exceeds size limit", async () => {
      const largeBlob = new Blob([new Uint8Array(2000)], {
        type: "image/webp"
      });
      const compactBlob = new Blob([new Uint8Array(500)], {
        type: "image/webp"
      });

      const mockCanvas = {
        toBlob: (
          cb: (blob: Blob | null) => void,
          type?: string,
          quality?: number
        ) => {
          if (type === "image/webp") {
            if (quality === 0.9) cb(largeBlob);
            else if (quality === 0.8) cb(compactBlob);
            else cb(null);
          } else {
            cb(null);
          }
        }
      } as unknown as HTMLCanvasElement;

      const result = await exportCanvasBlob(mockCanvas, 1000);
      expect(result).toBe(compactBlob);
    });

    it("falls back to JPEG when WebP silently outputs PNG (Safari fallback)", async () => {
      const pngBlob = new Blob(["png-fallback"], { type: "image/png" });
      const jpegBlob = new Blob(["jpeg-content"], { type: "image/jpeg" });

      const mockCanvas = {
        toBlob: (
          cb: (blob: Blob | null) => void,
          type?: string,
          _quality?: number
        ) => {
          if (type === "image/webp") {
            cb(pngBlob);
          } else if (type === "image/jpeg") {
            cb(jpegBlob);
          } else {
            cb(null);
          }
        }
      } as unknown as HTMLCanvasElement;

      const result = await exportCanvasBlob(mockCanvas, 1024);
      expect(result).toBe(jpegBlob);
    });

    it("falls back to JPEG when WebP returns null", async () => {
      const jpegBlob = new Blob(["jpeg-content"], { type: "image/jpeg" });

      const mockCanvas = {
        toBlob: (
          cb: (blob: Blob | null) => void,
          type?: string,
          _quality?: number
        ) => {
          if (type === "image/webp") {
            cb(null);
          } else if (type === "image/jpeg") {
            cb(jpegBlob);
          } else {
            cb(null);
          }
        }
      } as unknown as HTMLCanvasElement;

      const result = await exportCanvasBlob(mockCanvas, 1024);
      expect(result).toBe(jpegBlob);
    });

    it("returns null if both WebP and JPEG exceed size limit", async () => {
      const hugeBlob = new Blob([new Uint8Array(5000)], {
        type: "image/jpeg"
      });

      const mockCanvas = {
        toBlob: (cb: (blob: Blob | null) => void) => {
          cb(hugeBlob);
        }
      } as unknown as HTMLCanvasElement;

      const result = await exportCanvasBlob(mockCanvas, 1000);
      expect(result).toBeNull();
    });
  });
});
