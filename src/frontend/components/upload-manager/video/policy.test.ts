import { describe, expect, it } from "bun:test";

import {
  calculateOutputDimensions,
  chooseAudioTrack,
  decideCannotCopy,
  decidePath,
  isDirectContainerMime,
  MAX_DURATION_S,
  needsSlowOptimizationWarning,
  REJECT_MESSAGES,
  resolveFrameRate,
  roundEven,
  type CapabilitySnapshot,
  type ProbeResult
} from "./policy";

function createMockProbe(overrides: Partial<ProbeResult> = {}): ProbeResult {
  return {
    duration: 30,
    mimeType: "video/mp4",
    video: {
      codec: "avc",
      displayWidth: 1920,
      displayHeight: 1080,
      codedWidth: 1920,
      codedHeight: 1080,
      fps: 30
    },
    audio: {
      tracks: [
        {
          id: 1,
          codec: "aac"
        }
      ],
      chosenTrackId: 1,
      chosenCodec: "aac"
    },
    ...overrides
  };
}

function createMockCaps(
  overrides: Partial<CapabilitySnapshot> = {}
): CapabilitySnapshot {
  return {
    webcodecsDecodes: true,
    nativePlayback: true,
    wasm: true,
    webcodecsEncodesAvc: true,
    webcodecsAudio: true,
    ...overrides
  };
}

describe("policy pure functions", () => {
  describe("roundEven", () => {
    it("rounds numbers to the nearest even integer", () => {
      expect(roundEven(100)).toBe(100);
      expect(roundEven(101)).toBe(102);
      expect(roundEven(101.6)).toBe(102);
      expect(roundEven(1080)).toBe(1080);
      expect(roundEven(1079.8)).toBe(1080);
    });
  });

  describe("isDirectContainerMime", () => {
    it("accepts video/mp4 and video/quicktime", () => {
      expect(isDirectContainerMime("video/mp4")).toBe(true);
      expect(isDirectContainerMime("video/quicktime")).toBe(true);
      expect(isDirectContainerMime("VIDEO/MP4")).toBe(true);
    });

    it("strips codec parameters before matching", () => {
      expect(isDirectContainerMime('video/mp4; codecs="avc1.640028"')).toBe(
        true
      );
      expect(
        isDirectContainerMime('video/quicktime; codecs="hvc1.1.6.L123.B0"')
      ).toBe(true);
    });

    it("rejects non-direct container MIME types and empty values", () => {
      expect(isDirectContainerMime("video/webm")).toBe(false);
      expect(isDirectContainerMime("video/x-matroska")).toBe(false);
      expect(isDirectContainerMime(null)).toBe(false);
      expect(isDirectContainerMime(undefined)).toBe(false);
      expect(isDirectContainerMime("")).toBe(false);
    });
  });

  describe("chooseAudioTrack", () => {
    it("returns null for empty or missing tracks", () => {
      expect(chooseAudioTrack([])).toBeNull();
    });

    it("prefers the first aac track", () => {
      const tracks = [
        { id: 1, codec: "opus" },
        { id: 2, codec: "aac" },
        { id: 3, codec: "aac" }
      ];
      expect(chooseAudioTrack(tracks)?.id).toBe(2);
    });

    it("falls back to the primary track when no aac track exists", () => {
      const tracks = [
        { id: 1, codec: "opus" },
        { id: 2, codec: "vorbis" }
      ];
      expect(chooseAudioTrack(tracks)?.id).toBe(1);
    });
  });

  describe("calculateOutputDimensions", () => {
    it("never upscales and keeps dimensions when scale is 1", () => {
      const res = calculateOutputDimensions({
        displayWidth: 640,
        displayHeight: 360,
        decoderTier: "webcodecs"
      });
      expect(res.width).toBe(640);
      expect(res.height).toBe(360);
      expect(res.scale).toBe(1);
      expect(res.resize).toBe(false);
    });

    it("scales 4K down to 1080p landscape", () => {
      const res = calculateOutputDimensions({
        displayWidth: 3840,
        displayHeight: 2160,
        decoderTier: "webcodecs"
      });
      expect(res.width).toBe(1920);
      expect(res.height).toBe(1080);
      expect(res.scale).toBe(0.5);
      expect(res.resize).toBe(true);
    });

    it("scales 4K down to 1080p portrait", () => {
      const res = calculateOutputDimensions({
        displayWidth: 2160,
        displayHeight: 3840,
        decoderTier: "webcodecs"
      });
      expect(res.width).toBe(1080);
      expect(res.height).toBe(1920);
      expect(res.scale).toBe(0.5);
      expect(res.resize).toBe(true);
    });

    it("ensures even dimensions on odd inputs", () => {
      const res = calculateOutputDimensions({
        displayWidth: 1001,
        displayHeight: 501,
        decoderTier: "webcodecs"
      });
      expect(res.width % 2).toBe(0);
      expect(res.height % 2).toBe(0);
    });

    it("wasm decoder halves coded dimensions until they fit 1080p", () => {
      const res = calculateOutputDimensions({
        displayWidth: 3840,
        displayHeight: 2160,
        codedWidth: 3840,
        codedHeight: 2160,
        decoderTier: "wasm"
      });
      expect(res.width).toBe(1920);
      expect(res.height).toBe(1080);
      expect(res.halvings).toBe(1);
      expect(res.resize).toBe(true);
    });
  });

  describe("resolveFrameRate", () => {
    it("returns the ceiling when the source exceeds it beyond tolerance", () => {
      expect(resolveFrameRate(60, 30)).toBe(30);
      expect(resolveFrameRate(120, 60)).toBe(60);
      expect(resolveFrameRate(59.94, 24)).toBe(24);
    });

    it("returns undefined when the source is within the ceiling plus tolerance", () => {
      expect(resolveFrameRate(30, 30)).toBeUndefined();
      expect(resolveFrameRate(60.9, 60)).toBeUndefined();
      expect(resolveFrameRate(24, 30)).toBeUndefined();
      expect(resolveFrameRate(61.0, 60)).toBeUndefined();
    });
  });

  describe("decidePath", () => {
    it("rejects no-video when video track is null", () => {
      const probe = createMockProbe({ video: null, duration: 200 });
      const res = decidePath(probe, createMockCaps());
      expect(res.path).toBe("reject");
      if (res.path === "reject") {
        expect(res.reason).toBe("no-video");
        expect(REJECT_MESSAGES[res.reason]).toBeTruthy();
      }
    });

    it("selects direct for compliant H.264 + AAC MP4 and MOV", () => {
      expect(
        decidePath(createMockProbe({ mimeType: "video/mp4" }), createMockCaps())
      ).toEqual({ path: "direct" });

      expect(
        decidePath(
          createMockProbe({ mimeType: "video/quicktime" }),
          createMockCaps()
        )
      ).toEqual({ path: "direct" });
    });

    it("selects direct when MIME includes codec parameters", () => {
      const probe = createMockProbe({
        mimeType: 'video/mp4; codecs="avc1.640028, mp4a.40.2"'
      });
      expect(decidePath(probe, createMockCaps())).toEqual({ path: "direct" });
    });

    it("allows direct upload for compliant MP4/MOV longer than 180s", () => {
      const probe = createMockProbe({
        mimeType: "video/mp4",
        duration: 600
      });
      expect(decidePath(probe, createMockCaps())).toEqual({ path: "direct" });

      const movProbe = createMockProbe({
        mimeType: "video/quicktime",
        duration: MAX_DURATION_S + 120
      });
      expect(decidePath(movProbe, createMockCaps())).toEqual({
        path: "direct"
      });
    });

    it("selects direct for compliant video with no audio", () => {
      const probe = createMockProbe({ mimeType: "video/mp4", audio: null });
      expect(decidePath(probe, createMockCaps())).toEqual({ path: "direct" });
    });

    it("selects copy for compliant H.264 + AAC MKV and WebM", () => {
      const mkvProbe = createMockProbe({ mimeType: "video/x-matroska" });
      expect(decidePath(mkvProbe, createMockCaps())).toEqual({
        path: "copy",
        audioTrackId: 1
      });

      const webmProbe = createMockProbe({
        mimeType: "video/webm",
        audio: null
      });
      expect(decidePath(webmProbe, createMockCaps())).toEqual({
        path: "copy",
        audioTrackId: null
      });
    });

    it("accepts exactly 180s duration for copy and transcode", () => {
      const copyProbe = createMockProbe({
        mimeType: "video/x-matroska",
        duration: 180.0
      });
      expect(decidePath(copyProbe, createMockCaps()).path).toBe("copy");

      const transcodeProbe = createMockProbe({
        mimeType: "video/mp4",
        duration: 180.0,
        video: {
          codec: "hevc",
          displayWidth: 1920,
          displayHeight: 1080,
          codedWidth: 1920,
          codedHeight: 1080,
          fps: 30
        }
      });
      expect(decidePath(transcodeProbe, createMockCaps()).path).toBe(
        "transcode"
      );
    });

    it("rejects too-long when duration > 180s and video is not direct", () => {
      const mkvProbe = createMockProbe({
        mimeType: "video/x-matroska",
        duration: 180.1
      });
      expect(decidePath(mkvProbe, createMockCaps())).toEqual({
        path: "reject",
        reason: "too-long"
      });

      const hevcMp4Probe = createMockProbe({
        mimeType: "video/mp4",
        duration: 180.1,
        video: {
          codec: "hevc",
          displayWidth: 1920,
          displayHeight: 1080,
          codedWidth: 1920,
          codedHeight: 1080,
          fps: 30
        }
      });
      expect(decidePath(hevcMp4Probe, createMockCaps())).toEqual({
        path: "reject",
        reason: "too-long"
      });

      const oversized4kProbe = createMockProbe({
        mimeType: "video/mp4",
        duration: 180.1,
        video: {
          codec: "avc",
          displayWidth: 3840,
          displayHeight: 2160,
          codedWidth: 3840,
          codedHeight: 2160,
          fps: 30
        }
      });
      expect(decidePath(oversized4kProbe, createMockCaps())).toEqual({
        path: "reject",
        reason: "too-long"
      });
    });

    it("respects fps tolerance (60 + 1 = 61fps is direct/copy, 61.1fps is transcode)", () => {
      const probeWithin = createMockProbe({
        video: {
          codec: "avc",
          displayWidth: 1920,
          displayHeight: 1080,
          codedWidth: 1920,
          codedHeight: 1080,
          fps: 61.0
        }
      });
      expect(decidePath(probeWithin, createMockCaps()).path).toBe("direct");

      const probeOver = createMockProbe({
        video: {
          codec: "avc",
          displayWidth: 1920,
          displayHeight: 1080,
          codedWidth: 1920,
          codedHeight: 1080,
          fps: 61.1
        }
      });
      const resOver = decidePath(probeOver, createMockCaps());
      expect(resOver.path).toBe("transcode");
      if (resOver.path === "transcode") {
        expect(resOver.reasons).toContain("fps");
        expect(resOver.fpsCeiling).toBe(60);
      }
    });

    it("forces transcode when forceTranscode, decoder, or encoder override is set", () => {
      const probe = createMockProbe();
      const res = decidePath(probe, createMockCaps(), {
        forceTranscode: true
      });
      expect(res.path).toBe("transcode");
      if (res.path === "transcode") {
        expect(res.reasons).toContain("forced");
      }

      const resEncoder = decidePath(probe, createMockCaps(), {
        encoder: "wasm"
      });
      expect(resEncoder.path).toBe("transcode");
      if (resEncoder.path === "transcode") {
        expect(resEncoder.encoderTier).toBe("wasm");
      }
    });

    it("downscales 4K H.264 to 1080p", () => {
      const probe = createMockProbe({
        video: {
          codec: "avc",
          displayWidth: 3840,
          displayHeight: 2160,
          codedWidth: 3840,
          codedHeight: 2160,
          fps: 30
        }
      });
      const res = decidePath(probe, createMockCaps());
      expect(res.path).toBe("transcode");
      if (res.path === "transcode") {
        expect(res.reasons).toContain("resolution");
        expect(res.output.width).toBe(1920);
        expect(res.output.height).toBe(1080);
        expect(res.output.resize).toBe(true);
      }
    });

    it("clamps >60fps H.264 to 60fps", () => {
      const probe = createMockProbe({
        video: {
          codec: "avc",
          displayWidth: 1920,
          displayHeight: 1080,
          codedWidth: 1920,
          codedHeight: 1080,
          fps: 120
        }
      });
      const res = decidePath(probe, createMockCaps());
      expect(res.path).toBe("transcode");
      if (res.path === "transcode") {
        expect(res.reasons).toContain("fps");
        expect(res.fpsCeiling).toBe(60);
      }
    });

    it("detects codec:hevc reason for HEVC sources", () => {
      const probe = createMockProbe({
        video: {
          codec: "hevc",
          displayWidth: 1920,
          displayHeight: 1080,
          codedWidth: 1920,
          codedHeight: 1080,
          fps: 30
        }
      });
      const res = decidePath(probe, createMockCaps());
      expect(res.path).toBe("transcode");
      if (res.path === "transcode") {
        expect(res.reasons).toContain("codec:hevc");
      }
    });

    it("fallback chain chooses webcodecs decoder first", () => {
      const probe = createMockProbe({
        video: {
          codec: "hevc",
          displayWidth: 1920,
          displayHeight: 1080,
          codedWidth: 1920,
          codedHeight: 1080,
          fps: 30
        }
      });
      const res = decidePath(
        probe,
        createMockCaps({ webcodecsDecodes: true, nativePlayback: true })
      );
      expect(res.path).toBe("transcode");
      if (res.path === "transcode") {
        expect(res.decoderTier).toBe("webcodecs");
      }
    });

    it("fallback chain falls back to native decoder when webcodecs cannot decode", () => {
      const probe = createMockProbe({
        video: {
          codec: "hevc",
          displayWidth: 1920,
          displayHeight: 1080,
          codedWidth: 1920,
          codedHeight: 1080,
          fps: 30
        }
      });
      const res = decidePath(
        probe,
        createMockCaps({ webcodecsDecodes: false, nativePlayback: true })
      );
      expect(res.path).toBe("transcode");
      if (res.path === "transcode") {
        expect(res.decoderTier).toBe("native");
      }
    });

    it("returns needs-trial when native playback is untested and reached in chain", () => {
      const probe = createMockProbe({
        video: {
          codec: "hevc",
          displayWidth: 1920,
          displayHeight: 1080,
          codedWidth: 1920,
          codedHeight: 1080,
          fps: 30
        }
      });
      const res = decidePath(
        probe,
        createMockCaps({
          webcodecsDecodes: false,
          nativePlayback: "untested"
        })
      );
      expect(res.path).toBe("needs-trial");
    });

    it("fallback chain falls back to wasm decoder for HEVC when native fails", () => {
      const probe = createMockProbe({
        video: {
          codec: "hevc",
          displayWidth: 1920,
          displayHeight: 1080,
          codedWidth: 1920,
          codedHeight: 1080,
          fps: 30
        }
      });
      const res = decidePath(
        probe,
        createMockCaps({
          webcodecsDecodes: false,
          nativePlayback: false,
          wasm: true
        })
      );
      expect(res.path).toBe("transcode");
      if (res.path === "transcode") {
        expect(res.decoderTier).toBe("wasm");
      }
    });

    it("rejects undecodable-source when all decoder tiers fail", () => {
      const probe = createMockProbe({
        video: {
          codec: "hevc",
          displayWidth: 1920,
          displayHeight: 1080,
          codedWidth: 1920,
          codedHeight: 1080,
          fps: 30
        }
      });
      const res = decidePath(
        probe,
        createMockCaps({
          webcodecsDecodes: false,
          nativePlayback: false,
          wasm: false
        })
      );
      expect(res.path).toBe("reject");
      if (res.path === "reject") {
        expect(res.reason).toBe("undecodable-source");
      }
    });

    it("rejects undecodable-source for non-HEVC video when webcodecs and native fail", () => {
      const probe = createMockProbe({
        video: {
          codec: "vp9",
          displayWidth: 1920,
          displayHeight: 1080,
          codedWidth: 1920,
          codedHeight: 1080,
          fps: 30
        }
      });
      const res = decidePath(
        probe,
        createMockCaps({
          webcodecsDecodes: false,
          nativePlayback: false,
          wasm: true
        })
      );
      expect(res.path).toBe("reject");
      if (res.path === "reject") {
        expect(res.reason).toBe("undecodable-source");
      }
    });

    it("respects forced decoder tier and rejects forced-tier-unavailable if unavailable", () => {
      const probe = createMockProbe({
        video: {
          codec: "hevc",
          displayWidth: 1920,
          displayHeight: 1080,
          codedWidth: 1920,
          codedHeight: 1080,
          fps: 30
        }
      });

      const resAvailable = decidePath(probe, createMockCaps({ wasm: true }), {
        decoder: "wasm"
      });
      expect(resAvailable.path).toBe("transcode");
      if (resAvailable.path === "transcode") {
        expect(resAvailable.decoderTier).toBe("wasm");
      }

      const resUnavailable = decidePath(
        probe,
        createMockCaps({ wasm: false }),
        { decoder: "wasm" }
      );
      expect(resUnavailable.path).toBe("reject");
      if (resUnavailable.path === "reject") {
        expect(resUnavailable.reason).toBe("forced-tier-unavailable");
      }
    });

    it("encoder tier falls back from webcodecs to wasm", () => {
      const probe = createMockProbe({
        video: {
          codec: "hevc",
          displayWidth: 1920,
          displayHeight: 1080,
          codedWidth: 1920,
          codedHeight: 1080,
          fps: 30
        }
      });

      const resWebCodecs = decidePath(
        probe,
        createMockCaps({ webcodecsEncodesAvc: true, wasm: true })
      );
      expect(resWebCodecs.path).toBe("transcode");
      if (resWebCodecs.path === "transcode") {
        expect(resWebCodecs.encoderTier).toBe("webcodecs");
      }

      const resWasm = decidePath(
        probe,
        createMockCaps({ webcodecsEncodesAvc: false, wasm: true })
      );
      expect(resWasm.path).toBe("transcode");
      if (resWasm.path === "transcode") {
        expect(resWasm.encoderTier).toBe("wasm");
      }
    });

    it("rejects no-h264-encoder when all encoder tiers fail", () => {
      const probe = createMockProbe({
        video: {
          codec: "hevc",
          displayWidth: 1920,
          displayHeight: 1080,
          codedWidth: 1920,
          codedHeight: 1080,
          fps: 30
        }
      });
      const res = decidePath(
        probe,
        createMockCaps({ webcodecsEncodesAvc: false, wasm: false })
      );
      expect(res.path).toBe("reject");
      if (res.path === "reject") {
        expect(res.reason).toBe("no-h264-encoder");
      }
    });

    it("handles non-aac audio rules correctly", () => {
      const probe = createMockProbe({
        video: {
          codec: "hevc",
          displayWidth: 1920,
          displayHeight: 1080,
          codedWidth: 1920,
          codedHeight: 1080,
          fps: 30
        },
        audio: {
          tracks: [{ id: 1, codec: "opus" }],
          chosenTrackId: 1,
          chosenCodec: "opus"
        }
      });

      const resOk = decidePath(
        probe,
        createMockCaps({
          webcodecsAudio: true,
          webcodecsDecodes: true
        })
      );
      expect(resOk.path).toBe("transcode");
      if (resOk.path === "transcode") {
        expect(resOk.transcodeAudio).toBe(true);
      }

      const resNative = decidePath(
        probe,
        createMockCaps({
          webcodecsAudio: true,
          webcodecsDecodes: false,
          nativePlayback: true
        })
      );
      expect(resNative.path).toBe("reject");
      if (resNative.path === "reject") {
        expect(resNative.reason).toBe("audio-unsupported");
      }

      const resNoAudioSupport = decidePath(
        probe,
        createMockCaps({
          webcodecsAudio: false,
          webcodecsDecodes: true
        })
      );
      expect(resNoAudioSupport.path).toBe("reject");
      if (resNoAudioSupport.path === "reject") {
        expect(resNoAudioSupport.reason).toBe("audio-unsupported");
      }
    });
  });

  describe("decideCannotCopy", () => {
    it("re-decides a compliant MKV video into transcode with cannot-copy reason", () => {
      const probe = createMockProbe({ mimeType: "video/x-matroska" });
      const caps = createMockCaps();

      const normalRes = decidePath(probe, caps);
      expect(normalRes.path).toBe("copy");

      const cannotCopyRes = decideCannotCopy(probe, caps);
      expect(cannotCopyRes.path).toBe("transcode");
      if (cannotCopyRes.path === "transcode") {
        expect(cannotCopyRes.reasons).toContain("cannot-copy");
        expect(cannotCopyRes.reasons).not.toContain("forced");
        expect(cannotCopyRes.decoderTier).toBe("webcodecs");
        expect(cannotCopyRes.encoderTier).toBe("webcodecs");
      }
    });

    it("honestly rejects when no tier is available for transcoding", () => {
      const probe = createMockProbe({ mimeType: "video/x-matroska" });
      const caps = createMockCaps({
        webcodecsEncodesAvc: false,
        wasm: false
      });

      const res = decideCannotCopy(probe, caps);
      expect(res.path).toBe("reject");
      if (res.path === "reject") {
        expect(res.reason).toBe("no-h264-encoder");
      }
    });
  });

  describe("needsSlowOptimizationWarning", () => {
    it("returns false for direct, copy, and reject decisions", () => {
      const probe = createMockProbe();
      const caps = createMockCaps({ webcodecsEncodesAvc: false });

      expect(
        needsSlowOptimizationWarning(probe, caps, { path: "direct" })
      ).toBe(false);
      expect(
        needsSlowOptimizationWarning(probe, caps, {
          path: "copy",
          audioTrackId: 1
        })
      ).toBe(false);
      expect(
        needsSlowOptimizationWarning(probe, caps, {
          path: "reject",
          reason: "too-long"
        })
      ).toBe(false);
    });

    it("returns true for transcode when either decoder or encoder is wasm", () => {
      const probe = createMockProbe();
      const caps = createMockCaps();

      expect(
        needsSlowOptimizationWarning(probe, caps, {
          path: "transcode",
          decoderTier: "webcodecs",
          encoderTier: "webcodecs",
          reasons: ["resolution"],
          output: { width: 1920, height: 1080, scale: 0.5, resize: true },
          fpsCeiling: 60,
          audioTrackId: 1,
          transcodeAudio: false
        })
      ).toBe(false);

      expect(
        needsSlowOptimizationWarning(probe, caps, {
          path: "transcode",
          decoderTier: "wasm",
          encoderTier: "webcodecs",
          reasons: ["codec:hevc"],
          output: { width: 1920, height: 1080, scale: 1, resize: false },
          fpsCeiling: 60,
          audioTrackId: 1,
          transcodeAudio: false
        })
      ).toBe(true);

      expect(
        needsSlowOptimizationWarning(probe, caps, {
          path: "transcode",
          decoderTier: "webcodecs",
          encoderTier: "wasm",
          reasons: ["codec:hevc"],
          output: { width: 1920, height: 1080, scale: 1, resize: false },
          fpsCeiling: 60,
          audioTrackId: 1,
          transcodeAudio: false
        })
      ).toBe(true);
    });

    it("returns true when decision is needs-trial regardless of encoder capability", () => {
      const probe = createMockProbe();
      const decision = {
        path: "needs-trial" as const,
        reasons: ["codec:hevc"]
      };

      expect(
        needsSlowOptimizationWarning(
          probe,
          createMockCaps({ webcodecsEncodesAvc: true }),
          decision
        )
      ).toBe(true);
      expect(
        needsSlowOptimizationWarning(
          probe,
          createMockCaps({ webcodecsEncodesAvc: false }),
          decision
        )
      ).toBe(true);
    });
  });
});
