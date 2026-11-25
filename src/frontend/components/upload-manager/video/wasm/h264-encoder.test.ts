import { afterEach, describe, expect, it } from "bun:test";
import type { VideoSample } from "mediabunny";

import { WasmH264Encoder } from "./h264-encoder";

class MockWorker {
  static instances: MockWorker[] = [];

  readonly url: string | URL;
  readonly posted: unknown[] = [];
  terminated = false;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  onmessageerror: ((event: MessageEvent) => void) | null = null;

  constructor(url: string | URL) {
    this.url = url;
    MockWorker.instances.push(this);
  }

  postMessage(data: unknown): void {
    this.posted.push(data);
  }

  terminate(): void {
    this.terminated = true;
  }

  emitMessage(data: unknown): void {
    this.onmessage?.({ data } as MessageEvent);
  }

  emitError(message = "worker crashed", error?: Error): void {
    this.onerror?.({ message, error } as ErrorEvent);
  }

  emitMessageError(): void {
    this.onmessageerror?.({} as MessageEvent);
  }
}

function makeFakeSample(timestamp: number, duration = 1 / 30): VideoSample {
  return {
    timestamp,
    duration,
    codedWidth: 2,
    codedHeight: 2,
    format: "I420",
    colorSpace: {
      primaries: "bt709",
      transfer: "bt709",
      matrix: "bt709",
      fullRange: false
    },
    copyTo(dest: Uint8Array) {
      dest.fill(16);
    }
  } as unknown as VideoSample;
}

const originalWorker = globalThis.Worker;

afterEach(() => {
  globalThis.Worker = originalWorker;
  MockWorker.instances = [];
});

async function createInitializedEncoder(
  onError = (_err: unknown) => undefined
) {
  globalThis.Worker = MockWorker as unknown as typeof Worker;
  const encoder = new WasmH264Encoder();
  Object.assign(encoder, {
    config: { width: 2, height: 2, framerate: 30 },
    onPacket: () => undefined,
    onError
  });

  const initPromise = encoder.init();
  const worker = MockWorker.instances.at(-1)!;
  expect(worker.url).toBe("/vendor/video/h264-worker.js");
  worker.emitMessage({ type: "ready" });
  await initPromise;

  return { encoder, worker };
}

function captureOutcome<T>(promise: Promise<T>) {
  return promise.then(
    value => ({ status: "fulfilled" as const, value }),
    reason => ({ status: "rejected" as const, reason })
  );
}

async function expectRejectedWith(
  outcomePromise: ReturnType<typeof captureOutcome>,
  message: string
) {
  const outcome = await outcomePromise;
  expect(outcome.status).toBe("rejected");
  if (outcome.status === "rejected") {
    expect(outcome.reason).toBeInstanceOf(Error);
    expect((outcome.reason as Error).message).toBe(message);
  }
}

describe("WasmH264Encoder", () => {
  it("flush() drains multiple in-flight frames without hanging before sending finalize", async () => {
    const { encoder, worker } = await createInitializedEncoder();

    // First encode leaves 1 frame in flight (does not wait when length < 2)
    await encoder.encode(makeFakeSample(0));

    // Second encode reaches length >= 2 and waits for first frame-done
    const encode2 = encoder.encode(makeFakeSample(0.033));
    worker.emitMessage({ type: "frame-done" });
    await encode2;

    // Now 1 frame ack remains in flight; flush() must wait for it before posting finalize
    let flushSettled = false;
    const flushPromise = encoder.flush().catch(() => {
      flushSettled = true;
    });

    // Give microtasks a tick: finalize must NOT have been posted yet
    await Promise.resolve();
    expect(
      worker.posted.some(m => (m as { type: string }).type === "finalize")
    ).toBe(false);
    expect(flushSettled).toBe(false);

    // Completing the remaining frame ack allows flush() to post finalize
    worker.emitMessage({ type: "frame-done" });
    await new Promise(resolve => setTimeout(resolve, 0));

    expect(
      worker.posted.some(m => (m as { type: string }).type === "finalize")
    ).toBe(true);

    // Clean up via close()
    await encoder.close();
    await flushPromise;
  });

  it("close() rejects pending init(), encode(), and flush() promises and terminates worker", async () => {
    globalThis.Worker = MockWorker as unknown as typeof Worker;

    // Case 1: close() during pending init()
    const initEncoder = new WasmH264Encoder();
    Object.assign(initEncoder, {
      config: { width: 2, height: 2, framerate: 30 },
      onPacket: () => undefined,
      onError: () => undefined
    });
    const pendingInit = captureOutcome(initEncoder.init());
    const initWorker = MockWorker.instances[0]!;
    await initEncoder.close();
    await expectRejectedWith(pendingInit, "WasmH264Encoder closed");
    expect(initWorker.terminated).toBe(true);

    // Case 2: close() during pending encode() and pending flush()
    const { encoder, worker } = await createInitializedEncoder();
    await encoder.encode(makeFakeSample(0));
    const pendingEncode = captureOutcome(encoder.encode(makeFakeSample(0.033)));
    const pendingFlush = captureOutcome(encoder.flush());

    await encoder.close();

    await Promise.all([
      expectRejectedWith(pendingEncode, "WasmH264Encoder closed"),
      expectRejectedWith(pendingFlush, "WasmH264Encoder closed")
    ]);
    expect(worker.terminated).toBe(true);

    // Case 3: close() during pending finalize
    const { encoder: enc3, worker: worker3 } = await createInitializedEncoder();
    const pendingFinalize = captureOutcome(enc3.flush());
    await Promise.resolve();
    expect(
      worker3.posted.some(m => (m as { type: string }).type === "finalize")
    ).toBe(true);

    await enc3.close();
    await expectRejectedWith(pendingFinalize, "WasmH264Encoder closed");
    expect(worker3.terminated).toBe(true);
  });

  it("rejects ALL pending acks and calls onError on worker { type: 'error' }", async () => {
    const reported: unknown[] = [];
    const { encoder, worker } = await createInitializedEncoder(err => {
      reported.push(err);
      return undefined;
    });

    await encoder.encode(makeFakeSample(0));
    const encode2 = captureOutcome(encoder.encode(makeFakeSample(0.033)));
    const flushPromise = captureOutcome(encoder.flush());

    worker.emitMessage({ type: "error", message: "x264 failed" });

    await Promise.all([
      expectRejectedWith(encode2, "x264 failed"),
      expectRejectedWith(flushPromise, "x264 failed")
    ]);
    expect(
      (encoder as unknown as { pendingFrameAcks: unknown[] }).pendingFrameAcks
    ).toHaveLength(0);
    expect(reported).toHaveLength(1);
    expect((reported[0] as Error).message).toBe("x264 failed");

    await encoder.close();
  });

  it("rejects ALL pending acks and calls onError on worker.onerror", async () => {
    const reported: unknown[] = [];
    const { encoder, worker } = await createInitializedEncoder(err => {
      reported.push(err);
      return undefined;
    });

    await encoder.encode(makeFakeSample(0));
    const encode2 = captureOutcome(encoder.encode(makeFakeSample(0.033)));
    const flushPromise = captureOutcome(encoder.flush());

    worker.emitError("script load failure");

    await Promise.all([
      expectRejectedWith(encode2, "script load failure"),
      expectRejectedWith(flushPromise, "script load failure")
    ]);
    expect(
      (encoder as unknown as { pendingFrameAcks: unknown[] }).pendingFrameAcks
    ).toHaveLength(0);
    expect(reported).toHaveLength(1);
    expect((reported[0] as Error).message).toBe("script load failure");

    await encoder.close();
  });

  it("rejects ALL pending acks and calls onError on worker.onmessageerror", async () => {
    const reported: unknown[] = [];
    const { encoder, worker } = await createInitializedEncoder(err => {
      reported.push(err);
      return undefined;
    });

    await encoder.encode(makeFakeSample(0));
    const encode2 = captureOutcome(encoder.encode(makeFakeSample(0.033)));
    const flushPromise = captureOutcome(encoder.flush());

    worker.emitMessageError();

    await Promise.all([
      expectRejectedWith(encode2, "WASM H.264 worker message error"),
      expectRejectedWith(flushPromise, "WASM H.264 worker message error")
    ]);
    expect(
      (encoder as unknown as { pendingFrameAcks: unknown[] }).pendingFrameAcks
    ).toHaveLength(0);
    expect(reported).toHaveLength(1);
    expect((reported[0] as Error).message).toBe(
      "WASM H.264 worker message error"
    );

    await encoder.close();
  });
});
