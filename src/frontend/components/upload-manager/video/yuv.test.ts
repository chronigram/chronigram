import { describe, expect, it } from "bun:test";

import {
  halveI420,
  halveI420Multiple,
  highBitDepthToI420,
  i420ToRgba,
  libde265ImageToI420,
  nv12ToI420,
  packPlane
} from "./yuv";

function solid(y: number, u: number, v: number) {
  return new Uint8Array([y, y, y, y, u, v]);
}

function px(rgba: Uint8ClampedArray) {
  return Array.from(rgba.subarray(0, 4));
}

describe("i420ToRgba", () => {
  it("maps limited range BT.709 black, white and gray", () => {
    expect(px(i420ToRgba(solid(16, 128, 128), 2, 2))).toEqual([0, 0, 0, 255]);
    expect(px(i420ToRgba(solid(235, 128, 128), 2, 2))).toEqual([
      255, 255, 255, 255
    ]);
    const gray = px(i420ToRgba(solid(126, 128, 128), 2, 2));
    expect(gray[0]).toBeGreaterThan(120);
    expect(gray[0]).toBeLessThan(136);
    expect(gray[0]).toBe(gray[1]!);
    expect(gray[1]).toBe(gray[2]!);
  });

  it("maps BT.709 limited red, green and blue", () => {
    const red = px(i420ToRgba(solid(63, 102, 240), 2, 2));
    expect(red[0]).toBeGreaterThan(240);
    expect(red[1]).toBeLessThan(15);
    expect(red[2]).toBeLessThan(15);
    const green = px(i420ToRgba(solid(173, 42, 26), 2, 2));
    expect(green[1]).toBeGreaterThan(240);
    expect(green[0]).toBeLessThan(15);
    const blue = px(i420ToRgba(solid(32, 240, 118), 2, 2));
    expect(blue[2]).toBeGreaterThan(240);
    expect(blue[0]).toBeLessThan(15);
  });

  it("uses BT.601 coefficients when the matrix says so", () => {
    const red601 = px(
      i420ToRgba(solid(81, 90, 240), 2, 2, { matrix: "smpte170m" })
    );
    expect(red601[0]).toBeGreaterThan(245);
    expect(red601[1]).toBeLessThan(10);
    expect(red601[2]).toBeLessThan(10);
  });

  it("treats full range as untouched luma", () => {
    expect(
      px(i420ToRgba(solid(0, 128, 128), 2, 2, { fullRange: true }))
    ).toEqual([0, 0, 0, 255]);
    expect(
      px(i420ToRgba(solid(255, 128, 128), 2, 2, { fullRange: true }))
    ).toEqual([255, 255, 255, 255]);
  });
});

describe("yuv pure functions", () => {
  describe("packPlane", () => {
    it("returns slice when stride equals width", () => {
      const src = new Uint8Array([1, 2, 3, 4, 5, 6]);
      const res = packPlane(src, 3, 3, 2);
      expect(Array.from(res)).toEqual([1, 2, 3, 4, 5, 6]);
    });

    it("strips row padding when stride is greater than width", () => {
      // 2 rows of width 3, but stride is 5 (2 bytes padding per row)
      const src = new Uint8Array([10, 20, 30, 0, 0, 40, 50, 60, 0, 0]);
      const res = packPlane(src, 5, 3, 2);
      expect(Array.from(res)).toEqual([10, 20, 30, 40, 50, 60]);
    });
  });

  describe("nv12ToI420", () => {
    it("deinterleaves NV12 UV plane into planar I420", () => {
      // 2x2 image: Y plane (4 bytes) + UV plane (2 bytes: U0, V0)
      const nv12 = new Uint8Array([1, 2, 3, 4, 100, 200]);
      const i420 = nv12ToI420(nv12, 2, 2);
      expect(Array.from(i420)).toEqual([1, 2, 3, 4, 100, 200]);
    });

    it("deinterleaves 4x4 NV12 into I420", () => {
      const y = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16];
      const uv = [10, 20, 30, 40, 50, 60, 70, 80];
      const nv12 = new Uint8Array([...y, ...uv]);
      const i420 = nv12ToI420(nv12, 4, 4);

      expect(Array.from(i420.subarray(0, 16))).toEqual(y);
      expect(Array.from(i420.subarray(16, 20))).toEqual([10, 30, 50, 70]);
      expect(Array.from(i420.subarray(20, 24))).toEqual([20, 40, 60, 80]);
    });

    it("handles odd dimensions safely", () => {
      const y = new Array(9).fill(10);
      const uv = [1, 2, 3, 4, 5, 6, 7, 8];
      const nv12 = new Uint8Array([...y, ...uv]);
      const i420 = nv12ToI420(nv12, 3, 3);
      expect(i420.length).toBe(9 + 4 + 4);
      expect(Array.from(i420.subarray(9, 13))).toEqual([1, 3, 5, 7]);
      expect(Array.from(i420.subarray(13, 17))).toEqual([2, 4, 6, 8]);
    });
  });

  describe("highBitDepthToI420", () => {
    it("shifts 10-bit samples to 8-bit (divide by 4 / shift right 2)", () => {
      const samples10bit = [1020, 512, 256, 128, 64, 4];
      const buffer = new Uint8Array(12);
      const view = new DataView(buffer.buffer);
      for (let i = 0; i < samples10bit.length; i++) {
        view.setUint16(i * 2, samples10bit[i]!, true);
      }

      const res = highBitDepthToI420(buffer, 2, 2, 10);
      expect(Array.from(res)).toEqual([
        1020 >> 2,
        512 >> 2,
        256 >> 2,
        128 >> 2,
        64 >> 2,
        4 >> 2
      ]);
    });

    it("shifts 12-bit samples to 8-bit (divide by 16 / shift right 4)", () => {
      const samples12bit = [4095, 2048, 1024, 256, 64, 16];
      const buffer = new Uint8Array(12);
      const view = new DataView(buffer.buffer);
      for (let i = 0; i < samples12bit.length; i++) {
        view.setUint16(i * 2, samples12bit[i]!, true);
      }

      const res = highBitDepthToI420(buffer, 2, 2, 12);
      expect(Array.from(res)).toEqual([
        4095 >> 4,
        2048 >> 4,
        1024 >> 4,
        256 >> 4,
        64 >> 4,
        16 >> 4
      ]);
    });
  });

  describe("halveI420", () => {
    it("halves 4x4 image to 2x2 using 2x2 box filter averaging", () => {
      const y = [10, 20, 50, 60, 30, 40, 70, 80, 12, 12, 0, 0, 12, 12, 0, 4];
      const u = [10, 20, 30, 40];
      const v = [100, 100, 100, 100];

      const i420 = new Uint8Array([...y, ...u, ...v]);
      const { data, width, height } = halveI420(i420, 4, 4);

      expect(width).toBe(2);
      expect(height).toBe(2);
      expect(Array.from(data.subarray(0, 4))).toEqual([25, 65, 12, 1]);
      expect(data[4]).toBe(25);
      expect(data[5]).toBe(100);
    });

    it("handles multiple halvings correctly", () => {
      const totalY = 8 * 8;
      const totalU = 4 * 4;
      const totalV = 4 * 4;
      const frame = new Uint8Array(totalY + totalU + totalV);
      frame.fill(80, 0, totalY);
      frame.fill(128, totalY, totalY + totalU);
      frame.fill(64, totalY + totalU, totalY + totalU + totalV);

      const { data, width, height } = halveI420Multiple(frame, 8, 8, 2);
      expect(width).toBe(2);
      expect(height).toBe(2);
      expect(data[0]).toBe(80);
      expect(data[4]).toBe(128);
      expect(data[5]).toBe(64);
    });

    it("handles odd dimensions without crashing or out of bounds", () => {
      const total = 5 * 5 + 2 * (3 * 3);
      const frame = new Uint8Array(total).fill(100);
      const { data, width, height } = halveI420(frame, 5, 5);
      expect(width).toBe(2);
      expect(height).toBe(2);
      expect(data[0]).toBe(100);
    });
  });

  describe("libde265ImageToI420", () => {
    it("converts strided 8-bit image to packed I420", () => {
      const mockImage = {
        getImagePlane(c: number) {
          if (c === 0) {
            return {
              width: 2,
              height: 2,
              stride: 4,
              bytes: new Uint8Array([1, 2, 0, 0, 3, 4, 0, 0])
            };
          }
          if (c === 1) {
            return {
              width: 1,
              height: 1,
              stride: 2,
              bytes: new Uint8Array([110, 0])
            };
          }
          return {
            width: 1,
            height: 1,
            stride: 2,
            bytes: new Uint8Array([120, 0])
          };
        },
        getBitsPerPixel() {
          return 8;
        }
      };

      const { data, width, height } = libde265ImageToI420(mockImage, 0);
      expect(width).toBe(2);
      expect(height).toBe(2);
      expect(Array.from(data)).toEqual([1, 2, 3, 4, 110, 120]);
    });

    it("converts 10-bit image to 8-bit I420 and applies halvings", () => {
      const yBuf = new Uint8Array(4 * 4 * 2);
      new Uint16Array(yBuf.buffer).fill(400);

      const uBuf = new Uint8Array(2 * 2 * 2);
      new Uint16Array(uBuf.buffer).fill(512);

      const vBuf = new Uint8Array(2 * 2 * 2);
      new Uint16Array(vBuf.buffer).fill(256);

      const mockImage = {
        getImagePlane(c: number) {
          if (c === 0) return { width: 4, height: 4, stride: 8, bytes: yBuf };
          if (c === 1) return { width: 2, height: 2, stride: 4, bytes: uBuf };
          return { width: 2, height: 2, stride: 4, bytes: vBuf };
        },
        getBitsPerPixel() {
          return 10;
        }
      };

      const { data, width, height } = libde265ImageToI420(mockImage, 1);
      expect(width).toBe(2);
      expect(height).toBe(2);
      expect(data[0]).toBe(100);
      expect(data[4]).toBe(128);
      expect(data[5]).toBe(64);
    });
  });
});
