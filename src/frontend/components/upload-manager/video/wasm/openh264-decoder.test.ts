import { describe, expect, it } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  avcPacketToAnnexB,
  decodeAvcKeyframeToI420,
  parseAvcC
} from "./openh264-decoder";

const WASM_PATH = "node_modules/@enaium/openh264-kmp/openh264_wasm.wasm";

async function readKeyframe(file: string) {
  const { Input, BufferSource, MP4, EncodedPacketSink } =
    await import("mediabunny");
  const bytes = await Bun.file(file).arrayBuffer();
  const input = new Input({ source: new BufferSource(bytes), formats: [MP4] });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) throw new Error("no video track");
    const config = await track.getDecoderConfig();
    const sink = new EncodedPacketSink(track);
    const packet = await sink.getFirstKeyPacket();
    if (!packet) throw new Error("no keyframe");
    return { packet, description: config?.description };
  } finally {
    input.dispose();
  }
}

function lumaRange(data: Uint8Array, width: number, height: number) {
  let min = 255;
  let max = 0;
  for (let i = 0; i < width * height; i++) {
    const v = data[i] ?? 0;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  return max - min;
}

describe("avcC helpers", () => {
  it("parses SPS and PPS and the NAL length size", () => {
    const desc = new Uint8Array([
      1, 0x64, 0, 0x28, 0xff, 0xe1, 0, 3, 0x67, 1, 2, 1, 0, 2, 0x68, 9
    ]);
    const parsed = parseAvcC(desc);
    expect(parsed.nalLengthSize).toBe(4);
    expect(parsed.parameterSets.map(p => Array.from(p))).toEqual([
      [0x67, 1, 2],
      [0x68, 9]
    ]);
  });

  it("rejects a truncated description", () => {
    expect(() => parseAvcC(new Uint8Array(3))).toThrow();
  });

  it("converts length-prefixed NALs to Annex B with parameter sets first", () => {
    const sps = new Uint8Array([0x67, 1]);
    const packet = new Uint8Array([0, 0, 0, 2, 0x65, 7, 0, 0, 0, 1, 0x41]);
    const out = avcPacketToAnnexB(packet, 4, [sps]);
    expect(Array.from(out)).toEqual([
      0, 0, 0, 1, 0x67, 1, 0, 0, 0, 1, 0x65, 7, 0, 0, 0, 1, 0x41
    ]);
  });

  it("passes Annex B packets through when there are no parameter sets", () => {
    const packet = new Uint8Array([0, 0, 0, 1, 0x65, 1]);
    expect(avcPacketToAnnexB(packet, 4, [])).toBe(packet);
  });
});

describe("decodeAvcKeyframeToI420", () => {
  const wasmSource = Bun.file(WASM_PATH).bytes();

  it("decodes the 720p H.264 fixture", async () => {
    const { packet, description } = await readKeyframe(
      "src/backend/modules/media/fixtures/video/h264.mp4"
    );
    const res = await decodeAvcKeyframeToI420({
      packetData: packet.data,
      description,
      wasmSource: await wasmSource
    });
    expect(res.width).toBe(1280);
    expect(res.height).toBe(720);
    expect(res.data.length).toBe(1280 * 720 * 1.5);
  });

  it("decodes the rotated H.264 fixture", async () => {
    const { packet, description } = await readKeyframe(
      "src/backend/modules/media/fixtures/video/rot90.mp4"
    );
    const res = await decodeAvcKeyframeToI420({
      packetData: packet.data,
      description,
      wasmSource: await wasmSource
    });
    expect(res.width).toBeGreaterThan(0);
    expect(res.height).toBeGreaterThan(0);
    expect(res.data.length).toBe(
      res.width * res.height +
        2 * Math.ceil(res.width / 2) * Math.ceil(res.height / 2)
    );
  });

  // Needs an ffmpeg with libx264 (High profile, CABAC, 8x8 transform). The
  // fixtures in the repo are Baseline/Constrained, so the test skips without it.
  const hasLibx264 =
    Bun.which("ffmpeg") !== null &&
    (Bun.spawnSync(["ffmpeg", "-hide_banner", "-encoders"])
      .stdout?.toString()
      .includes("libx264") ??
      false);

  it.skipIf(!hasLibx264)(
    "decodes a High profile CABAC 1080p clip",
    async () => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), "chronigram-h264-"));
      const clip = path.join(dir, "high.mp4");
      try {
        const proc = Bun.spawnSync([
          "ffmpeg",
          "-v",
          "error",
          "-f",
          "lavfi",
          "-i",
          "testsrc2=size=1920x1080:rate=30:duration=1",
          "-c:v",
          "libx264",
          "-profile:v",
          "high",
          "-level",
          "4.0",
          "-pix_fmt",
          "yuv420p",
          "-bf",
          "2",
          "-y",
          clip
        ]);
        expect(proc.exitCode).toBe(0);
        const { packet, description } = await readKeyframe(clip);
        const res = await decodeAvcKeyframeToI420({
          packetData: packet.data,
          description,
          wasmSource: await wasmSource
        });
        expect(res.width).toBe(1920);
        expect(res.height).toBe(1080);
        expect(lumaRange(res.data, res.width, res.height)).toBeGreaterThan(50);
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  );
});
