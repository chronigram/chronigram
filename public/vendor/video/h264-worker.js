/* global importScripts, self, HME */
// Classic Worker running h264-mp4-encoder

importScripts("/vendor/video/h264-mp4-encoder.web.js");

let encoder = null;

self.onmessage = async event => {
  const data = event.data;
  if (!data || typeof data !== "object") {
    return;
  }

  try {
    switch (data.type) {
      case "init": {
        encoder = await HME.createH264MP4Encoder();
        encoder.width = data.width;
        encoder.height = data.height;
        encoder.frameRate = data.frameRate ?? 30;
        if (data.kbps && data.kbps > 0) {
          encoder.kbps = data.kbps;
        } else {
          encoder.quantizationParameter = data.quantizationParameter ?? 28;
        }
        encoder.speed = data.speed ?? 10;
        encoder.groupOfPictures =
          data.groupOfPictures ?? Math.round(2 * encoder.frameRate);
        encoder.initialize();
        self.postMessage({ type: "ready" });
        break;
      }

      case "frame": {
        if (!encoder) {
          throw new Error("Encoder not initialized");
        }
        const uint8 = new Uint8Array(data.buffer);
        if (data.kind === "yuv") {
          encoder.addFrameYuv(uint8);
        } else if (data.kind === "rgba") {
          encoder.addFrameRgba(uint8);
        } else {
          throw new Error(`Unknown frame kind: ${data.kind}`);
        }
        self.postMessage({ type: "frame-done" });
        break;
      }

      case "finalize": {
        if (!encoder) {
          throw new Error("Encoder not initialized");
        }
        encoder.finalize();
        const mp4Bytes = encoder.FS.readFile(encoder.outputFilename);
        const buffer = mp4Bytes.buffer.slice(
          mp4Bytes.byteOffset,
          mp4Bytes.byteOffset + mp4Bytes.byteLength
        );
        encoder.delete();
        encoder = null;
        self.postMessage({ type: "result", buffer }, [buffer]);
        break;
      }

      default:
        throw new Error(`Unknown worker message type: ${data.type}`);
    }
  } catch (err) {
    const message = err && err.message ? err.message : String(err);
    self.postMessage({ type: "error", message });
  }
};
