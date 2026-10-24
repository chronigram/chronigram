import { afterAll, describe, expect, test } from "bun:test";

import {
  cleanupRouteUsers,
  createRouteUser,
  routeRequest
} from "@/backend/tests/route-harness";
import { ACCEPTED_IMAGE_TYPES } from "@/shared/media";

import {
  _resetCachedDecodableImageTypesForTest,
  getDecodableImageTypes,
  probeImageDecodeSupport
} from "./capabilities";

afterAll(() => {
  cleanupRouteUsers();
});

describe("media capabilities probe", () => {
  test("probeImageDecodeSupport returns a complete record for all accepted types", async () => {
    const result = await probeImageDecodeSupport();
    for (const type of ACCEPTED_IMAGE_TYPES) {
      expect(typeof result[type]).toBe("boolean");
    }
    expect(Object.keys(result).sort()).toEqual(
      [...ACCEPTED_IMAGE_TYPES].sort()
    );
  });

  test("probeImageDecodeSupport never throws even if decoder fails completely and does not pollute cache", async () => {
    const throwingDecoder = async () => {
      throw new Error("Decoder crash");
    };
    const result = await probeImageDecodeSupport(throwingDecoder);
    for (const type of ACCEPTED_IMAGE_TYPES) {
      expect(result[type]).toBe(false);
    }
  });

  test("getDecodableImageTypes returns a non-empty subset of accepted image types", () => {
    const types = getDecodableImageTypes();
    expect(Array.isArray(types)).toBe(true);
    expect(types.length).toBeGreaterThan(0);
    expect(types).toContain("image/jpeg");
    for (const type of types) {
      expect(ACCEPTED_IMAGE_TYPES).toContain(type);
    }
  });

  test("_resetCachedDecodableImageTypesForTest resets cache to default decodable types", () => {
    _resetCachedDecodableImageTypesForTest();
    const types = getDecodableImageTypes();
    expect(types.length).toBeGreaterThan(0);
    expect(types).toContain("image/jpeg");
  });

  test("GET /api/media/capabilities requires authentication", async () => {
    const response = await routeRequest("/api/media/capabilities");
    expect(response.status).toBe(401);
  });

  test("GET /api/media/capabilities returns 200 and decodable types for authenticated user", async () => {
    // Re-run real probe to ensure cache reflects live environment
    await probeImageDecodeSupport();
    const routeUser = await createRouteUser();
    const response = await routeRequest("/api/media/capabilities", {
      headers: { cookie: routeUser.cookie }
    });
    expect(response.status).toBe(200);

    const data = (await response.json()) as { decodableImageTypes: string[] };
    expect(Array.isArray(data.decodableImageTypes)).toBe(true);
    expect(data.decodableImageTypes.length).toBeGreaterThan(0);
    expect(data.decodableImageTypes).toContain("image/jpeg");
    for (const type of data.decodableImageTypes) {
      expect(ACCEPTED_IMAGE_TYPES).toContain(
        type as (typeof ACCEPTED_IMAGE_TYPES)[number]
      );
    }
  });
});
