export const NETWORK_ERROR_MESSAGE = "Couldn't reach the server";

// Eden builds its wrapper message from `String(value)`, so keep `toString`
// free of the class-name prefix. `cause` preserves the original fetch error.
export class NetworkError extends Error {
  constructor(cause: unknown) {
    super(NETWORK_ERROR_MESSAGE, { cause });
    this.name = "NetworkError";
  }

  override toString(): string {
    return NETWORK_ERROR_MESSAGE;
  }
}

// Eden stores the original rejection at `.value`; genuine HTTP failures store
// parsed response bodies there instead.
export function isNetworkFailure(err: unknown): boolean {
  return (
    err instanceof NetworkError ||
    (typeof err === "object" &&
      err !== null &&
      (err as { value?: unknown }).value instanceof NetworkError)
  );
}

// Translate network failures before Eden wraps them. Use the browser call
// signature because Bun's `typeof fetch` also requires its `preconnect` member.
export const fetchWithNetworkError = async (
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<Response> => {
  try {
    return await globalThis.fetch(input, init);
  } catch (err) {
    if (err instanceof TypeError) throw new NetworkError(err);
    throw err;
  }
};
