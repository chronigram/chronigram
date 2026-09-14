import { expect, test } from "bun:test";

import { api } from "@/frontend/api/eden";

import {
  apiErrorMessage,
  fetchWithNetworkError,
  isNetworkFailure,
  NetworkError,
  NETWORK_ERROR_MESSAGE
} from "./api-error";

test("NetworkError renders the bare message but keeps detection fields", () => {
  const original = new TypeError("Failed to fetch");
  const err = new NetworkError(original);

  expect(err.message).toBe(NETWORK_ERROR_MESSAGE);
  // Eden builds its wrapper's message from String(value) — must stay unprefixed.
  expect(String(err)).toBe(NETWORK_ERROR_MESSAGE);
  expect(err.name).toBe("NetworkError");
  expect(err.cause).toBe(original);
  expect(err).toBeInstanceOf(NetworkError);
});

test("isNetworkFailure detects the raw and Eden-wrapped forms, nothing else", () => {
  expect(isNetworkFailure(new NetworkError(new TypeError("x")))).toBe(true);
  expect(
    isNetworkFailure(
      Object.assign(new Error(NETWORK_ERROR_MESSAGE), {
        status: 503,
        value: new NetworkError(new TypeError("x"))
      })
    )
  ).toBe(true);

  // A genuine 503 response wraps a parsed body object, not an error.
  expect(
    isNetworkFailure(
      Object.assign(new Error("Service unavailable"), {
        status: 503,
        value: { code: "internal", message: "Service unavailable" }
      })
    )
  ).toBe(false);
  expect(isNetworkFailure(new Error("boom"))).toBe(false);
  expect(isNetworkFailure(new TypeError("not from fetch"))).toBe(false);
  expect(isNetworkFailure(null)).toBe(false);
});

test("apiErrorMessage prefers the response envelope over Eden's wrapper", () => {
  // Eden sets `message` to String(parsedBody), so a JSON body arrives as
  // "[object Object]" while the real message sits on `.value`.
  const eden = Object.assign(new Error("[object Object]"), {
    status: 409,
    value: { code: "conflict", message: "Profile setup already completed" }
  });

  expect(apiErrorMessage(eden, "fallback")).toBe(
    "Profile setup already completed"
  );
});

test("apiErrorMessage surfaces a violation, then a wrapped network error", () => {
  const violation = Object.assign(new Error("[object Object]"), {
    status: 422,
    value: {
      code: "validation_failed",
      message: "Request validation failed",
      violations: [{ field: "email", message: "Invalid email" }]
    }
  });
  expect(apiErrorMessage(violation, "fallback")).toBe("Invalid email");

  const wrapped = Object.assign(new Error(NETWORK_ERROR_MESSAGE), {
    status: 503,
    value: new NetworkError(new TypeError("Failed to fetch"))
  });
  expect(apiErrorMessage(wrapped, "fallback")).toBe(NETWORK_ERROR_MESSAGE);
});

test("apiErrorMessage falls back when no usable message is present", () => {
  expect(apiErrorMessage(undefined, "fallback")).toBe("fallback");
  expect(apiErrorMessage({}, "fallback")).toBe("fallback");
  expect(apiErrorMessage(new Error("plain failure"), "fallback")).toBe(
    "plain failure"
  );
});

test("apiErrorMessage unwraps a genuine Eden error envelope", async () => {
  // Pins the Eden behavior this helper exists for: the rejection is an Error
  // whose `message` is String(body) — "[object Object]" for JSON — with the
  // parsed apiError body on `value`.
  await withFetchStub(
    async () =>
      new Response(
        JSON.stringify({
          code: "conflict",
          message: "Profile setup already completed"
        }),
        { status: 409, headers: { "content-type": "application/json" } }
      ),
    async () => {
      const { error } = await api.users.get();

      expect(error).toBeInstanceOf(Error);
      expect((error as unknown as Error).message).toBe("[object Object]");
      expect(apiErrorMessage(error, "fallback")).toBe(
        "Profile setup already completed"
      );
    }
  );
});

type FetchStub = (
  input: RequestInfo | URL,
  init?: RequestInit
) => Promise<Response>;

function withFetchStub(
  stub: FetchStub,
  run: () => Promise<void>
): Promise<void> {
  const original = globalThis.fetch;
  globalThis.fetch = stub as unknown as typeof fetch;
  return run().finally(() => {
    globalThis.fetch = original;
  });
}

test("fetchWithNetworkError translates TypeError rejections into NetworkError", async () => {
  const original = new TypeError("Failed to fetch");
  await withFetchStub(
    async () => {
      throw original;
    },
    async () => {
      try {
        await fetchWithNetworkError("http://localhost/api");
        throw new Error("expected fetchWithNetworkError to reject");
      } catch (err) {
        expect(err).toBeInstanceOf(NetworkError);
        expect((err as NetworkError).cause).toBe(original);
      }
    }
  );
});

test("fetchWithNetworkError passes responses and non-TypeError rejections through", async () => {
  await withFetchStub(
    async () => new Response("{}", { status: 200 }),
    async () => {
      const response = await fetchWithNetworkError("http://localhost/api");
      expect(response.status).toBe(200);
    }
  );

  const other = new Error("aborted mid-flight");
  await withFetchStub(
    async () => {
      throw other;
    },
    async () => {
      await expect(fetchWithNetworkError("http://localhost/api")).rejects.toBe(
        other
      );
    }
  );
});
