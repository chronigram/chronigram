import { describe, expect, test } from "bun:test";

import { userIsAdmin } from "./auth";

describe("userIsAdmin", () => {
  test("returns true for exact 'admin' role", () => {
    expect(userIsAdmin({ role: "admin" })).toBe(true);
  });

  test("returns true for comma-separated roles containing 'admin'", () => {
    expect(userIsAdmin({ role: "user,admin" })).toBe(true);
    expect(userIsAdmin({ role: "admin,user" })).toBe(true);
    expect(userIsAdmin({ role: "member,admin,moderator" })).toBe(true);
  });

  test("returns false for non-admin roles", () => {
    expect(userIsAdmin({ role: "user" })).toBe(false);
    expect(userIsAdmin({ role: "adminuser" })).toBe(false);
    expect(userIsAdmin({ role: "administrator" })).toBe(false);
  });

  test("returns false for missing, null, or undefined role or user", () => {
    expect(userIsAdmin({ role: "" })).toBe(false);
    expect(userIsAdmin({ role: null })).toBe(false);
    expect(userIsAdmin({ role: undefined })).toBe(false);
    expect(userIsAdmin({})).toBe(false);
    expect(userIsAdmin(null)).toBe(false);
    expect(userIsAdmin(undefined)).toBe(false);
  });
});
