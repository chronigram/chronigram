import {
  exportCanvasBlob,
  fileNameForBlobType,
  isBlankFrame
} from "@/frontend/lib/canvas";

export { isBlankFrame };

export function calculatePosterSeekTime(duration: number): number {
  if (!Number.isFinite(duration) || duration <= 0) return 0;
  return Math.min(1, duration / 2);
}

type CapturePosterOptions = {
  timeoutMs?: number;
  createVideoElement?: () => HTMLVideoElement;
  createCanvasElement?: () => HTMLCanvasElement;
};

type VideoMetadata = {
  width: number;
  height: number;
  duration: number;
};

export type VideoPosterResult = {
  poster: File | null;
  meta: VideoMetadata | null;
};

export async function captureVideoPoster(
  file: File,
  options: CapturePosterOptions = {}
): Promise<VideoPosterResult> {
  if (typeof document === "undefined" && !options.createVideoElement) {
    return { poster: null, meta: null };
  }

  const timeoutMs = options.timeoutMs ?? 8000;
  let url: string | null = null;
  let video: HTMLVideoElement | null = null;

  try {
    url = URL.createObjectURL(file);
    video = options.createVideoElement
      ? options.createVideoElement()
      : document.createElement("video");

    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";

    let meta: VideoMetadata | null = null;

    const capturePromise = new Promise<VideoPosterResult>(resolve => {
      if (!video) {
        resolve({ poster: null, meta: null });
        return;
      }

      video.onloadedmetadata = () => {
        if (!video) return;
        meta = {
          width: video.videoWidth,
          height: video.videoHeight,
          duration: video.duration
        };
        video.currentTime = calculatePosterSeekTime(video.duration);
      };

      video.onseeked = async () => {
        if (!video) {
          resolve({ poster: null, meta });
          return;
        }

        try {
          const width = video.videoWidth;
          const height = video.videoHeight;
          if (width <= 0 || height <= 0) {
            resolve({ poster: null, meta });
            return;
          }

          if (meta) {
            meta.width = width;
            meta.height = height;
          } else {
            meta = {
              width,
              height,
              duration: video.duration
            };
          }

          const canvas = options.createCanvasElement
            ? options.createCanvasElement()
            : document.createElement("canvas");
          canvas.width = width;
          canvas.height = height;

          const ctx = canvas.getContext("2d");
          if (!ctx) {
            resolve({ poster: null, meta });
            return;
          }

          ctx.drawImage(video, 0, 0, width, height);
          const imageData = ctx.getImageData(0, 0, width, height);
          if (isBlankFrame(imageData)) {
            resolve({ poster: null, meta });
            return;
          }

          const blob = await exportCanvasBlob(canvas);
          if (!blob) {
            resolve({ poster: null, meta });
            return;
          }

          const fileName = fileNameForBlobType(file.name, blob.type);
          const poster = new File([blob], fileName, { type: blob.type });
          resolve({ poster, meta });
        } catch {
          resolve({ poster: null, meta });
        }
      };

      video.onerror = () => resolve({ poster: null, meta: null });
      video.src = url!;
    });

    const timeoutPromise = new Promise<VideoPosterResult>(resolve => {
      setTimeout(() => resolve({ poster: null, meta }), timeoutMs);
    });

    return await Promise.race([capturePromise, timeoutPromise]);
  } catch {
    return { poster: null, meta: null };
  } finally {
    if (url) {
      URL.revokeObjectURL(url);
    }
    if (video) {
      video.onloadedmetadata = null;
      video.onseeked = null;
      video.onerror = null;
      try {
        video.removeAttribute("src");
        video.load?.();
      } catch {
        // Ignore cleanup errors
      }
    }
  }
}
