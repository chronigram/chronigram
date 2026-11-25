export interface TrialStep {
  step: string;
  ms: number;
}

export interface TrialResult {
  ok: boolean;
  steps: TrialStep[];
  failedStep: string | null;
}

const LOADEDDATA_TIMEOUT_MS = 8000;
const RVFC_TIMEOUT_MS = 2000;

function createAbortError(): DOMException {
  return new DOMException("Aborted", "AbortError");
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw createAbortError();
  }
}

export async function runPlaybackTrial(
  video: HTMLVideoElement,
  signal?: AbortSignal
): Promise<TrialResult> {
  throwIfAborted(signal);
  const steps: TrialStep[] = [];

  try {
    // Step 1: loadeddata within 8 s and videoWidth > 0
    const t0 = performance.now();
    const loaded = await new Promise<boolean>((resolve, reject) => {
      if (signal?.aborted) {
        reject(createAbortError());
        return;
      }
      if (video.error) {
        resolve(false);
        return;
      }
      if (video.readyState >= 2 && video.videoWidth > 0) {
        resolve(true);
        return;
      }

      let timer: ReturnType<typeof setTimeout> | null = null;

      const cleanup = () => {
        if (timer) clearTimeout(timer);
        video.removeEventListener("loadeddata", onLoaded);
        video.removeEventListener("error", onError);
        signal?.removeEventListener("abort", onAbort);
      };

      const onLoaded = () => {
        cleanup();
        resolve(video.videoWidth > 0);
      };

      const onError = () => {
        cleanup();
        resolve(false);
      };

      const onAbort = () => {
        cleanup();
        reject(createAbortError());
      };

      timer = setTimeout(() => {
        cleanup();
        resolve(false);
      }, LOADEDDATA_TIMEOUT_MS);

      video.addEventListener("loadeddata", onLoaded, { once: true });
      video.addEventListener("error", onError, { once: true });
      signal?.addEventListener("abort", onAbort, { once: true });
    });

    throwIfAborted(signal);
    const ms1 = Math.round(performance.now() - t0);
    steps.push({ step: "loadeddata", ms: ms1 });
    if (!loaded) {
      return { ok: false, steps, failedStep: "loadeddata" };
    }

    // Step 2: await video.play() resolves
    const tPlay = performance.now();
    let playOk = false;
    try {
      await new Promise<void>((resolve, reject) => {
        if (signal?.aborted) {
          reject(createAbortError());
          return;
        }
        const onAbort = () => {
          reject(createAbortError());
        };
        signal?.addEventListener("abort", onAbort, { once: true });
        video.play().then(
          () => {
            signal?.removeEventListener("abort", onAbort);
            resolve();
          },
          err => {
            signal?.removeEventListener("abort", onAbort);
            reject(err);
          }
        );
      });
      playOk = true;
    } catch (err) {
      if (
        signal?.aborted ||
        (err instanceof DOMException && err.name === "AbortError")
      ) {
        throw createAbortError();
      }
      steps.push({
        step: "play",
        ms: Math.round(performance.now() - tPlay)
      });
      return { ok: false, steps, failedStep: "play" };
    }
    if (playOk) {
      steps.push({
        step: "play",
        ms: Math.round(performance.now() - tPlay)
      });
    }

    throwIfAborted(signal);

    // Step 3: first requestVideoFrameCallback within 2 s
    const tRvfc = performance.now();
    if (typeof video.requestVideoFrameCallback !== "function") {
      steps.push({
        step: "requestVideoFrameCallback",
        ms: Math.round(performance.now() - tRvfc)
      });
      return { ok: false, steps, failedStep: "requestVideoFrameCallback" };
    }

    const rvfcFired = await new Promise<boolean>((resolve, reject) => {
      if (signal?.aborted) {
        reject(createAbortError());
        return;
      }

      let timer: ReturnType<typeof setTimeout> | null = null;
      let handle: number | null = null;

      const cleanup = () => {
        if (timer) clearTimeout(timer);
        if (
          handle !== null &&
          typeof video.cancelVideoFrameCallback === "function"
        ) {
          video.cancelVideoFrameCallback(handle);
        }
        video.removeEventListener("error", onError);
        signal?.removeEventListener("abort", onAbort);
      };

      const onError = () => {
        cleanup();
        resolve(false);
      };

      const onAbort = () => {
        cleanup();
        reject(createAbortError());
      };

      timer = setTimeout(() => {
        cleanup();
        resolve(false);
      }, RVFC_TIMEOUT_MS);

      video.addEventListener("error", onError, { once: true });
      signal?.addEventListener("abort", onAbort, { once: true });

      handle = video.requestVideoFrameCallback(() => {
        cleanup();
        resolve(true);
      });
    });

    throwIfAborted(signal);
    const ms3 = Math.round(performance.now() - tRvfc);
    steps.push({ step: "requestVideoFrameCallback", ms: ms3 });
    if (!rvfcFired) {
      return { ok: false, steps, failedStep: "requestVideoFrameCallback" };
    }

    // Step 4: drawImage onto cleared 16x16 canvas, then getImageData shows alpha > 0
    const tDraw = performance.now();
    const canvas = document.createElement("canvas");
    canvas.width = 16;
    canvas.height = 16;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) {
      steps.push({
        step: "drawImage",
        ms: Math.round(performance.now() - tDraw)
      });
      return { ok: false, steps, failedStep: "drawImage" };
    }

    ctx.clearRect(0, 0, 16, 16);
    ctx.drawImage(video, 0, 0, 16, 16);
    const imgData = ctx.getImageData(0, 0, 16, 16);
    let hasAlpha = false;
    for (let i = 3; i < imgData.data.length; i += 4) {
      if ((imgData.data[i] ?? 0) > 0) {
        hasAlpha = true;
        break;
      }
    }

    const ms4 = Math.round(performance.now() - tDraw);
    steps.push({ step: "drawImage", ms: ms4 });
    if (!hasAlpha) {
      return { ok: false, steps, failedStep: "drawImage" };
    }

    return { ok: true, steps, failedStep: null };
  } finally {
    // Step 5: cleanup: pause(), currentTime = 0
    try {
      video.pause();
      video.currentTime = 0;
    } catch {
      // Ignore pause and rewind errors during cleanup
    }
  }
}
