import { describe, expect, it, test } from "bun:test";

import { mediaAspectRatio, mediaHeight, mediaUrl, toVideoBlob } from "./media";

test("mediaUrl prefixes key with /media/", () => {
  expect(mediaUrl("abcd/1234.webp")).toBe("/media/abcd/1234.webp");
});

test("mediaAspectRatio returns width / height when both exist", () => {
  expect(mediaAspectRatio({ width: 1920, height: 1080 })).toBe("1920 / 1080");
  expect(mediaAspectRatio({ width: 400, height: 400 })).toBe("400 / 400");
});

test("mediaAspectRatio falls back to 1 / 1 when dimensions are missing or 0", () => {
  expect(mediaAspectRatio({ width: null, height: null })).toBe("1 / 1");
  expect(mediaAspectRatio({ width: 500, height: null })).toBe("1 / 1");
  expect(mediaAspectRatio({ width: null, height: 500 })).toBe("1 / 1");
  expect(mediaAspectRatio({ width: 0, height: 500 })).toBe("1 / 1");
  expect(mediaAspectRatio({ width: 500, height: 0 })).toBe("1 / 1");
});

test("mediaAspectRatio honors custom fallback", () => {
  expect(mediaAspectRatio({ width: null, height: null }, "4 / 3")).toBe(
    "4 / 3"
  );
});

test("mediaHeight caps height at maxHeight (default 240)", () => {
  expect(mediaHeight({ height: 1080 })).toBe(240);
  expect(mediaHeight({ height: 240 })).toBe(240);
  expect(mediaHeight({ height: 1080 }, 300)).toBe(300);
});

test("mediaHeight preserves small heights without upscaling", () => {
  expect(mediaHeight({ height: 120 })).toBe(120);
  expect(mediaHeight({ height: 60 })).toBe(60);
});

test("mediaHeight falls back to maxHeight when height is missing or 0", () => {
  expect(mediaHeight({ height: null })).toBe(240);
  expect(mediaHeight({ height: undefined })).toBe(240);
  expect(mediaHeight({ height: 0 })).toBe(240);
  expect(mediaHeight({ height: null }, 180)).toBe(180);
});

async function expectRelabelledWithIdenticalBytes(type: string) {
  const content = "untyped-video-data";
  const file = new File([content], "clip.mp4", { type });
  const blob = toVideoBlob(file);

  expect(blob).not.toBe(file);
  expect(blob.type).toBe("video/mp4");
  expect(blob.size).toBe(file.size);

  const fileBuf = await file.arrayBuffer();
  const blobBuf = await blob.arrayBuffer();
  expect(new Uint8Array(blobBuf)).toEqual(new Uint8Array(fileBuf));
}

describe("toVideoBlob", () => {
  it("returns the identical File object for accepted client video types", () => {
    const mp4File = new File(["mp4data"], "clip.mp4", { type: "video/mp4" });
    const movFile = new File(["movdata"], "clip.mov", {
      type: "video/quicktime"
    });
    const webmFile = new File(["webmdata"], "clip.webm", {
      type: "video/webm"
    });
    const mkvFile = new File(["mkvdata"], "clip.mkv", {
      type: "video/x-matroska"
    });

    expect(toVideoBlob(mp4File)).toBe(mp4File);
    expect(toVideoBlob(movFile)).toBe(movFile);
    expect(toVideoBlob(webmFile)).toBe(webmFile);
    expect(toVideoBlob(mkvFile)).toBe(mkvFile);
  });

  it("relabels a file with an empty type as video/mp4 with identical size and bytes", async () => {
    await expectRelabelledWithIdenticalBytes("");
  });

  it("relabels an application/octet-stream file as video/mp4 with identical size and bytes", async () => {
    await expectRelabelledWithIdenticalBytes("application/octet-stream");
  });

  it("relabels untyped .webm and .mkv files using their extension", () => {
    const webm = new File(["w"], "clip.webm", { type: "" });
    const mkv = new File(["m"], "clip.mkv", {
      type: "application/octet-stream"
    });

    expect(toVideoBlob(webm).type).toBe("video/webm");
    expect(toVideoBlob(mkv).type).toBe("video/x-matroska");
  });
});
