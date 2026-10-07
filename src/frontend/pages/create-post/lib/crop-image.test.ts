import { describe, expect, test } from "bun:test";

import {
  clampCropDimensions,
  fileNameForBlobType,
  WEBP_MAX_EDGE
} from "@/frontend/pages/create-post/lib/crop-image";
import { MAX_PIXELS } from "@/shared/media";

describe("crop-image pure helpers", () => {
  describe("clampCropDimensions", () => {
    test("no clamp under caps", () => {
      const result = clampCropDimensions(1000, 800, MAX_PIXELS, WEBP_MAX_EDGE);
      expect(result).toEqual({ width: 1000, height: 800 });
    });

    test("boundary at exactly maxPixels", () => {
      const result = clampCropDimensions(6144, 6144, MAX_PIXELS, WEBP_MAX_EDGE);
      expect(result).toEqual({ width: 6144, height: 6144 });
      expect(result.width * result.height).toBe(MAX_PIXELS);
    });

    test("over-pixel case scales down to stay within pixel cap", () => {
      // 7000x6000 = 42,000,000 > MAX_PIXELS (37,748,736), both edges under WEBP_MAX_EDGE (16383)
      const result = clampCropDimensions(7000, 6000, MAX_PIXELS, WEBP_MAX_EDGE);
      expect(result.width * result.height).toBeLessThanOrEqual(MAX_PIXELS);
      expect(result.width).toBeLessThan(7000);
      expect(result.height).toBeLessThan(6000);
      // Aspect ratio preserved within rounding tolerance
      expect(result.width / result.height).toBeCloseTo(7000 / 6000, 2);

      // Also verify 20000x2000
      const result2 = clampCropDimensions(
        20000,
        2000,
        MAX_PIXELS,
        WEBP_MAX_EDGE
      );
      expect(result2.width * result2.height).toBeLessThanOrEqual(MAX_PIXELS);
      expect(result2.width).toBeLessThanOrEqual(WEBP_MAX_EDGE);
    });

    test("long-edge-only case is edge-clamped to maxEdge", () => {
      // 30000x1000 = 30,000,000 (under MAX_PIXELS 37,748,736) but width > WEBP_MAX_EDGE (16383)
      const result = clampCropDimensions(
        30000,
        1000,
        MAX_PIXELS,
        WEBP_MAX_EDGE
      );
      expect(result.width).toBe(WEBP_MAX_EDGE);
      expect(result.height).toBe(Math.floor(1000 * (WEBP_MAX_EDGE / 30000)));
      expect(result.width * result.height).toBeLessThanOrEqual(MAX_PIXELS);
    });

    test("Math.floor never exceeds a cap on boundary conditions", () => {
      // Just over pixel cap: 6145 x 6144
      const result = clampCropDimensions(6145, 6144, MAX_PIXELS, WEBP_MAX_EDGE);
      expect(result.width * result.height).toBeLessThanOrEqual(MAX_PIXELS);
      expect(result.width).toBeLessThanOrEqual(WEBP_MAX_EDGE);
      expect(result.height).toBeLessThanOrEqual(WEBP_MAX_EDGE);

      // Just over edge cap: 16384 x 100
      const result2 = clampCropDimensions(
        16384,
        100,
        MAX_PIXELS,
        WEBP_MAX_EDGE
      );
      expect(result2.width).toBeLessThanOrEqual(WEBP_MAX_EDGE);
      expect(result2.width * result2.height).toBeLessThanOrEqual(MAX_PIXELS);
    });

    test("zero or negative dimensions fall back safely to 1x1", () => {
      expect(clampCropDimensions(0, 0, MAX_PIXELS, WEBP_MAX_EDGE)).toEqual({
        width: 1,
        height: 1
      });
      expect(clampCropDimensions(-10, 100, MAX_PIXELS, WEBP_MAX_EDGE)).toEqual({
        width: 1,
        height: 1
      });
    });
  });

  describe("fileNameForBlobType", () => {
    test("maps webp, jpeg, and png types correctly", () => {
      expect(fileNameForBlobType("photo.jpg", "image/webp")).toBe("photo.webp");
      expect(fileNameForBlobType("photo.png", "image/jpeg")).toBe("photo.jpg");
      expect(fileNameForBlobType("photo.webp", "image/png")).toBe("photo.png");
    });

    test("handles names with multiple dots", () => {
      expect(fileNameForBlobType("my.holiday.photo.jpg", "image/webp")).toBe(
        "my.holiday.photo.webp"
      );
    });

    test("handles extensionless names", () => {
      expect(fileNameForBlobType("vacation", "image/webp")).toBe(
        "vacation.webp"
      );
    });

    test("handles dotfiles and empty strings", () => {
      expect(fileNameForBlobType(".jpg", "image/webp")).toBe("photo.webp");
      expect(fileNameForBlobType(".hidden.jpg", "image/webp")).toBe(
        ".hidden.webp"
      );
      expect(fileNameForBlobType("", "image/jpeg")).toBe("photo.jpg");
      expect(fileNameForBlobType("   ", "image/webp")).toBe("photo.webp");
    });

    test("strips path prefixes", () => {
      expect(fileNameForBlobType("/uploads/pic.png", "image/webp")).toBe(
        "pic.webp"
      );
      expect(fileNameForBlobType("C:\\Users\\pic.jpg", "image/webp")).toBe(
        "pic.webp"
      );
    });
  });
});
