import { test, expect } from "bun:test";

import { randomId, randomPassword } from "./random";

test("randomId emits uuid v4 shape", () => {
  expect(randomId()).toMatch(
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
  );
});

test("randomId values do not collide at smoke scale", () => {
  const ids = new Set(Array.from({ length: 1000 }, randomId));
  expect(ids.size).toBe(1000);
});

test("randomPassword defaults to 16 chars from the reduced alphabet", () => {
  const pw = randomPassword();
  expect(pw).toHaveLength(16);
  expect(pw).toMatch(
    /^[abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789]+$/
  );
});

test("randomPassword honors a custom length", () => {
  expect(randomPassword(8)).toHaveLength(8);
});
