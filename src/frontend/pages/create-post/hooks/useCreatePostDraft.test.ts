import { describe, expect, it } from "bun:test";

import {
  filterSelectedFiles,
  isFullFrame,
  isPristine,
  isVideoItem,
  resolveUploadFile,
  shouldShowReset,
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

  it("accepts valid video files (mp4, mov) alongside images", () => {
    const files = [
      new File(["vid"], "clip.mp4", { type: "video/mp4" }),
      new File(["mov"], "clip.mov", { type: "video/quicktime" }),
      new File(["img"], "photo.jpg", { type: "image/jpeg" })
    ];
    const result = filterSelectedFiles(files, 0, 10);
    expect(result.accepted.length).toBe(3);
    expect(result.rejected.length).toBe(0);
  });

  it("records rejections for invalid video files", () => {
    const oversize = new File(["big"], "huge.mp4", { type: "video/mp4" });
    Object.defineProperty(oversize, "size", { value: 600 * 1024 * 1024 });

    const files = [
      oversize,
      new File(["mkv"], "clip.mkv", { type: "video/x-matroska" })
    ];
    const result = filterSelectedFiles(files, 0, 10);
    expect(result.accepted.length).toBe(0);
    expect(result.rejected.length).toBe(2);
    expect(result.rejected[0]?.name).toBe("huge.mp4");
    expect(result.rejected[1]?.name).toBe("clip.mkv");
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
