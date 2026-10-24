import { describe, expect, it } from "bun:test";
import type { Area } from "react-easy-crop";

import { ensureServerDecodable } from "./reencode";

describe("ensureServerDecodable", () => {
  const decodableSet = new Set(["image/jpeg", "image/png", "image/webp"]);

  it("passes through files whose type is in decodable set without re-encoding", async () => {
    const file = new File(["bytes"], "photo.jpg", { type: "image/jpeg" });
    let loadCalled = false;
    let cropCalled = false;

    const result = await ensureServerDecodable(file, decodableSet, {
      loadImageSize: async () => {
        loadCalled = true;
        return { width: 100, height: 100 };
      },
      getCroppedFile: async () => {
        cropCalled = true;
        return new File(["reencoded"], "photo.webp", { type: "image/webp" });
      }
    });

    expect(result).toBe(file);
    expect(loadCalled).toBe(false);
    expect(cropCalled).toBe(false);
  });

  it("re-encodes full frame when file type is undecodable and revokes object URL", async () => {
    const file = new File(["avifbytes"], "photo.avif", { type: "image/avif" });
    const reencodedFile = new File(["webpbytes"], "photo.webp", {
      type: "image/webp"
    });

    let observedUrl: string | null = null;
    let observedCrop: Area | null = null;
    let observedName: string | null = null;

    const originalRevoke = URL.revokeObjectURL;
    let revokedUrl: string | null = null;
    URL.revokeObjectURL = (url: string) => {
      revokedUrl = url;
      originalRevoke(url);
    };

    try {
      const result = await ensureServerDecodable(file, decodableSet, {
        loadImageSize: async url => {
          observedUrl = url;
          return { width: 800, height: 600 };
        },
        getCroppedFile: async (_url, pixelCrop, sourceName) => {
          observedCrop = pixelCrop;
          observedName = sourceName;
          return reencodedFile;
        }
      });

      expect(result).toBe(reencodedFile);
      expect(observedUrl ?? "").toStartWith("blob:");
      expect(observedCrop!).toEqual({ x: 0, y: 0, width: 800, height: 600 });
      expect(observedName!).toBe("photo.avif");
      expect(revokedUrl).toBe(observedUrl);
    } finally {
      URL.revokeObjectURL = originalRevoke;
    }
  });

  it("revokes object URL even if re-encoding fails", async () => {
    const file = new File(["avifbytes"], "corrupt.avif", {
      type: "image/avif"
    });

    const originalRevoke = URL.revokeObjectURL;
    let revokedUrl: string | null = null;
    URL.revokeObjectURL = (url: string) => {
      revokedUrl = url;
      originalRevoke(url);
    };

    try {
      await expect(
        ensureServerDecodable(file, decodableSet, {
          loadImageSize: async () => {
            throw new Error("Failed to load image");
          }
        })
      ).rejects.toThrow("Failed to load image");

      expect(revokedUrl ?? "").toStartWith("blob:");
    } finally {
      URL.revokeObjectURL = originalRevoke;
    }
  });
});
