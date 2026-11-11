import { describe, expect, test } from "bun:test";
import { rm } from "node:fs/promises";
import path from "node:path";

import { AppError } from "@/backend/lib/errors";
import {
  readVideoFacts,
  streamToFileWithLimit,
  validateVideoFacts,
  type RawVideoFacts
} from "@/backend/modules/media/video";
import { ErrorCode } from "@/shared/errors";
import {
  formatVideoAudioCodecErrorMessage,
  formatVideoCodecErrorMessage,
  VIDEO_INVALID_DIMENSIONS_OR_DURATION_MESSAGE,
  VIDEO_NO_VIDEO_TRACK_MESSAGE,
  VIDEO_NOT_READABLE_MESSAGE,
  VIDEO_PAYLOAD_TOO_LARGE_MESSAGE
} from "@/shared/media";

const fixturesDir = path.resolve(import.meta.dir, "fixtures/video");

describe("video probe and validation unit tests", () => {
  describe("validateVideoFacts", () => {
    const validBase: RawVideoFacts = {
      canRead: true,
      mimeType: 'video/mp4; codecs="avc1.64081f"',
      durationSeconds: 3,
      videoTrackPresent: true,
      videoCodec: "avc",
      codecString: "avc1.64081f",
      displayWidth: 1280,
      displayHeight: 720,
      rotation: 0,
      audioTrackPresent: false,
      audioCodec: null
    };

    test("accepts valid H.264 MP4 without audio", () => {
      const result = validateVideoFacts(validBase);
      expect(result).toEqual({
        mimeType: "video/mp4",
        ext: "mp4",
        width: 1280,
        height: 720,
        durationMs: 3000,
        codec: "avc1.64081f",
        rotation: 0
      });
    });

    test("accepts valid H.264 QuickTime with AAC audio", () => {
      const result = validateVideoFacts({
        ...validBase,
        mimeType: 'video/quicktime; codecs="avc1.64080d, mp4a.40.2"',
        audioTrackPresent: true,
        audioCodec: "aac"
      });
      expect(result).toEqual({
        mimeType: "video/quicktime",
        ext: "mov",
        width: 1280,
        height: 720,
        durationMs: 3000,
        codec: "avc1.64081f",
        rotation: 0
      });
    });

    test("Rule 1: rejects when canRead is false or mimeType is missing/unsupported", () => {
      expect(() =>
        validateVideoFacts({ ...validBase, canRead: false })
      ).toThrow(
        expect.objectContaining({
          status: 415,
          body: expect.objectContaining({
            code: ErrorCode.UNSUPPORTED_MEDIA,
            message: VIDEO_NOT_READABLE_MESSAGE
          })
        })
      );

      expect(() =>
        validateVideoFacts({ ...validBase, mimeType: null })
      ).toThrow(
        expect.objectContaining({
          status: 415,
          body: expect.objectContaining({
            code: ErrorCode.UNSUPPORTED_MEDIA,
            message: VIDEO_NOT_READABLE_MESSAGE
          })
        })
      );

      expect(() =>
        validateVideoFacts({ ...validBase, mimeType: "video/webm" })
      ).toThrow(
        expect.objectContaining({
          status: 415,
          body: expect.objectContaining({
            code: ErrorCode.UNSUPPORTED_MEDIA,
            message: VIDEO_NOT_READABLE_MESSAGE
          })
        })
      );
    });

    test("Rule 2: rejects when no video track is present", () => {
      expect(() =>
        validateVideoFacts({
          ...validBase,
          videoTrackPresent: false,
          videoCodec: null
        })
      ).toThrow(
        expect.objectContaining({
          status: 415,
          body: expect.objectContaining({
            code: ErrorCode.UNSUPPORTED_MEDIA,
            message: VIDEO_NO_VIDEO_TRACK_MESSAGE
          })
        })
      );
    });

    test("Rule 3: rejects when video codec is not avc, naming the detected codec", () => {
      expect(() =>
        validateVideoFacts({ ...validBase, videoCodec: "hevc" })
      ).toThrow(
        expect.objectContaining({
          status: 415,
          body: expect.objectContaining({
            code: ErrorCode.UNSUPPORTED_MEDIA,
            message: formatVideoCodecErrorMessage("hevc")
          })
        })
      );

      expect(() =>
        validateVideoFacts({ ...validBase, videoCodec: "vp9" })
      ).toThrow(
        expect.objectContaining({
          status: 415,
          body: expect.objectContaining({
            code: ErrorCode.UNSUPPORTED_MEDIA,
            message: formatVideoCodecErrorMessage("vp9")
          })
        })
      );
    });

    test("Rule 4: rejects non-AAC audio track, accepts AAC or no audio", () => {
      expect(() =>
        validateVideoFacts({
          ...validBase,
          audioTrackPresent: true,
          audioCodec: "opus"
        })
      ).toThrow(
        expect.objectContaining({
          status: 415,
          body: expect.objectContaining({
            code: ErrorCode.UNSUPPORTED_MEDIA,
            message: formatVideoAudioCodecErrorMessage("opus")
          })
        })
      );

      expect(() =>
        validateVideoFacts({
          ...validBase,
          audioTrackPresent: true,
          audioCodec: "mp3"
        })
      ).toThrow(
        expect.objectContaining({
          status: 415,
          body: expect.objectContaining({
            code: ErrorCode.UNSUPPORTED_MEDIA,
            message: formatVideoAudioCodecErrorMessage("mp3")
          })
        })
      );
    });

    test("Rule 5: rejects invalid duration or dimensions", () => {
      // Non-positive or infinite duration
      expect(() =>
        validateVideoFacts({ ...validBase, durationSeconds: 0 })
      ).toThrow(
        expect.objectContaining({
          status: 415,
          body: expect.objectContaining({
            message: VIDEO_INVALID_DIMENSIONS_OR_DURATION_MESSAGE
          })
        })
      );

      expect(() =>
        validateVideoFacts({
          ...validBase,
          durationSeconds: Number.POSITIVE_INFINITY
        })
      ).toThrow(
        expect.objectContaining({
          status: 415,
          body: expect.objectContaining({
            message: VIDEO_INVALID_DIMENSIONS_OR_DURATION_MESSAGE
          })
        })
      );

      // Non-positive dimensions
      expect(() =>
        validateVideoFacts({ ...validBase, displayWidth: 0 })
      ).toThrow(
        expect.objectContaining({
          status: 415,
          body: expect.objectContaining({
            message: VIDEO_INVALID_DIMENSIONS_OR_DURATION_MESSAGE
          })
        })
      );

      expect(() =>
        validateVideoFacts({ ...validBase, displayHeight: -100 })
      ).toThrow(
        expect.objectContaining({
          status: 415,
          body: expect.objectContaining({
            message: VIDEO_INVALID_DIMENSIONS_OR_DURATION_MESSAGE
          })
        })
      );
    });
  });

  describe("readVideoFacts on fixtures", () => {
    test("reads h264.mp4 accurately", async () => {
      const facts = await readVideoFacts(path.join(fixturesDir, "h264.mp4"));
      expect(facts.canRead).toBe(true);
      expect(facts.mimeType).toContain("video/mp4");
      expect(facts.videoTrackPresent).toBe(true);
      expect(facts.videoCodec).toBe("avc");
      expect(facts.codecString).toMatch(/^avc1\./);
      expect(facts.displayWidth).toBe(1280);
      expect(facts.displayHeight).toBe(720);
      expect(facts.rotation).toBe(0);
      expect(facts.durationSeconds).toBeCloseTo(3, 0);
      expect(facts.audioTrackPresent).toBe(false);
    });

    test("reads hevc.mp4 accurately", async () => {
      const facts = await readVideoFacts(path.join(fixturesDir, "hevc.mp4"));
      expect(facts.canRead).toBe(true);
      expect(facts.videoCodec).toBe("hevc");
      expect(facts.codecString).toMatch(/^hev1\./);
    });

    test("reads h264-aac.mov accurately", async () => {
      const facts = await readVideoFacts(
        path.join(fixturesDir, "h264-aac.mov")
      );
      expect(facts.canRead).toBe(true);
      expect(facts.mimeType).toContain("video/quicktime");
      expect(facts.videoCodec).toBe("avc");
      expect(facts.audioTrackPresent).toBe(true);
      expect(facts.audioCodec).toBe("aac");
    });

    test("reads rot90.mp4 with display dimensions and rotation", async () => {
      const facts = await readVideoFacts(path.join(fixturesDir, "rot90.mp4"));
      expect(facts.canRead).toBe(true);
      expect(facts.videoCodec).toBe("avc");
      expect(facts.displayWidth).toBe(720);
      expect(facts.displayHeight).toBe(1280);
      expect(facts.rotation).toBe(270);
    });

    test("reads garbage.bin with canRead = false", async () => {
      const facts = await readVideoFacts(path.join(fixturesDir, "garbage.bin"));
      expect(facts.canRead).toBe(false);
      expect(facts.videoTrackPresent).toBe(false);
    });
  });

  describe("streamToFileWithLimit", () => {
    test("writes file when within limit", async () => {
      const dest = path.join(fixturesDir, "temp-stream-ok.bin");
      try {
        const data = new Uint8Array([1, 2, 3, 4, 5]);
        const stream = new Response(data).body!;
        const bytes = await streamToFileWithLimit(stream, dest, 10);
        expect(bytes).toBe(5);
        expect(await Bun.file(dest).exists()).toBe(true);
      } finally {
        await rm(dest, { force: true });
      }
    });

    test("aborts with PAYLOAD_TOO_LARGE and leaves no temp file when limit is exceeded", async () => {
      const dest = path.join(fixturesDir, "temp-stream-large.bin");
      const data = new Uint8Array(2000);
      const stream = new Response(data).body!;

      let error: any;
      try {
        await streamToFileWithLimit(stream, dest, 500);
      } catch (err) {
        error = err;
      }

      expect(error).toBeInstanceOf(AppError);
      expect(error.status).toBe(413);
      expect(error.body.code).toBe(ErrorCode.PAYLOAD_TOO_LARGE);
      expect(error.body.message).toBe(VIDEO_PAYLOAD_TOO_LARGE_MESSAGE);
      expect(await Bun.file(dest).exists()).toBe(false);
    });
  });
});
