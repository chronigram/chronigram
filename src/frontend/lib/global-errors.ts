export type Crash = {
  key: string;
  message: string;
  detail: string;
  occurrences: number;
};

let counter = 0;
let currentCrash: Crash | null = null;
const subscribers = new Set<() => void>();

let started = false;

function notify(): void {
  for (const callback of subscribers) {
    callback();
  }
}

export function subscribe(callback: () => void): () => void {
  subscribers.add(callback);
  return () => {
    subscribers.delete(callback);
  };
}

export function getSnapshot(): Crash | null {
  return currentCrash;
}

export function extractErrorDetails(err: unknown): {
  message: string;
  detail: string;
} {
  if (typeof ErrorEvent !== "undefined" && err instanceof ErrorEvent) {
    return extractErrorDetails(err.error ?? err.message);
  }

  if (err instanceof Error) {
    const message = err.message
      ? err.name && !err.message.startsWith(`${err.name}:`)
        ? `${err.name}: ${err.message}`
        : err.message
      : err.name || "Error";
    const stack = err.stack;
    const detail = stack
      ? stack.includes(message)
        ? stack
        : `${message}\n${stack}`
      : message;
    return { message, detail };
  }

  if (typeof err === "string") {
    return { message: err, detail: err };
  }

  if (
    err &&
    typeof err === "object" &&
    "message" in err &&
    typeof (err as { message: unknown }).message === "string"
  ) {
    const errObj = err as { name?: unknown; message: string; stack?: unknown };
    const name = typeof errObj.name === "string" ? errObj.name : "";
    const msg = errObj.message;
    const message =
      name && !msg.startsWith(`${name}:`) ? `${name}: ${msg}` : msg;
    const stack = typeof errObj.stack === "string" ? errObj.stack : "";
    const detail = stack
      ? stack.includes(message)
        ? stack
        : `${message}\n${stack}`
      : message;
    return { message, detail };
  }

  const fallback = String(err ?? "Unknown error");
  return { message: fallback, detail: fallback };
}

export function reportCrash(err: unknown): void {
  console.error(err);

  const { message, detail } = extractErrorDetails(err);

  if (currentCrash !== null && currentCrash.message === message) {
    currentCrash = {
      ...currentCrash,
      occurrences: currentCrash.occurrences + 1
    };
  } else {
    counter += 1;
    currentCrash = {
      key: `crash-${counter}`,
      message,
      detail,
      occurrences: 1
    };
  }

  notify();
}

export function dismissCrash(): void {
  if (currentCrash === null) return;
  currentCrash = null;
  notify();
}

function handleErrorEvent(event: ErrorEvent): void {
  reportCrash(event.error ?? event.message);
}

function handleUnhandledRejection(event: PromiseRejectionEvent): void {
  event.preventDefault();
  reportCrash(event.reason);
}

export function startGlobalErrorReporting(): void {
  if (typeof window === "undefined" || started) {
    return;
  }
  started = true;
  window.addEventListener("error", handleErrorEvent);
  window.addEventListener("unhandledrejection", handleUnhandledRejection);
}

export function _resetForTesting(): void {
  if (typeof window !== "undefined" && started) {
    window.removeEventListener("error", handleErrorEvent);
    window.removeEventListener("unhandledrejection", handleUnhandledRejection);
  }
  started = false;
  counter = 0;
  currentCrash = null;
  subscribers.clear();
}
