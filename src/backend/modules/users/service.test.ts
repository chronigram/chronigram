import { afterAll, expect, test } from "bun:test";
import { eq } from "drizzle-orm";

import { user } from "@/backend/db/schema";
import { db } from "@/backend/lib/db";
import { AppError } from "@/backend/lib/errors";
import {
  bootstrapAdminId,
  deleteUsersWithUsername,
  insertTestUser,
  isUsernameTaken
} from "@/backend/tests/helpers";

import {
  completeProfile,
  getUserByUsername,
  updateProfile,
  validateUsername
} from "./service";

const adminId = bootstrapAdminId();
const adminHandle = "admin";

afterAll(() => {
  // Never delete the seeded bootstrap admin row. Only clean up test users that
  // claimed a handle we introduced.
  for (const h of ["jane", "john", "janedoe"]) deleteUsersWithUsername(h);
});

test("validateUsername lowercases and accepts valid handles", () => {
  expect(validateUsername("Jane")).toBe("jane");
  expect(validateUsername("  jane_doe  ")).toBe("jane_doe");
  expect(validateUsername("a1b2c3")).toBe("a1b2c3");
});

test("validateUsername rejects bad formats and reserved words", () => {
  // Format violations
  for (const bad of [
    "ab",
    "1abc",
    "_abc",
    "Jane Doe",
    "abc!",
    "a".repeat(31)
  ]) {
    expect(() => validateUsername(bad)).toThrow(AppError);
  }
  // Reserved — field-scoped message lives in body.violations
  for (const bad of ["api", "Admin"]) {
    let thrown: AppError | undefined;
    try {
      validateUsername(bad);
    } catch (e) {
      thrown = e as AppError;
    }
    expect(thrown?.body.violations?.[0]).toEqual({
      field: "username",
      message: "Username is reserved"
    });
  }
});

test("getUserByUsername resolves the seeded admin case-insensitively", () => {
  const found = getUserByUsername("ADMIN");
  expect(found.id).toBe(adminId);
  expect(found.username).toBe(adminHandle);
  expect(found.name).toBe("Administrator");
  expect(found.avatar).toBeNull();
});

test("getUserByUsername throws notFound for a missing handle", () => {
  expect(() => getUserByUsername("nobody_here_123")).toThrow(AppError);
});

test("isUsernameTaken reports the admin handle as taken", () => {
  expect(isUsernameTaken("admin")).toBe(true);
  expect(isUsernameTaken("ADMIN")).toBe(true);
  expect(isUsernameTaken("definitely_free_handle_xyz")).toBe(false);
});

test("updateProfile patches fields and re-validates the username", () => {
  const id = insertTestUser("janedoe");
  try {
    const updated = updateProfile(id, {
      name: "Jane Doe",
      bio: "hello world",
      username: "jane"
    });
    expect(updated.name).toBe("Jane Doe");
    expect(updated.bio).toBe("hello world");
    expect(updated.username).toBe("jane");
    expect(updated.avatarMediaId).toBeNull();
  } finally {
    deleteUsersWithUsername("janedoe");
    deleteUsersWithUsername("jane");
  }
});

test("updateProfile rejects a username already claimed by another user", () => {
  const _owner = insertTestUser("janedoe");
  const taker = insertTestUser("jane");
  try {
    let thrown: AppError | undefined;
    try {
      updateProfile(taker, { username: "janedoe" });
    } catch (e) {
      thrown = e as AppError;
    }
    expect(thrown?.body.violations?.[0]).toEqual({
      field: "username",
      message: "Username already taken"
    });
  } finally {
    deleteUsersWithUsername("janedoe");
    deleteUsersWithUsername("jane");
  }
});

test("updateProfile with an empty body is a no-op that returns the row", () => {
  const id = insertTestUser("john");
  try {
    const before = db.select().from(user).where(eq(user.id, id)).get();
    const result = updateProfile(id, {});
    const after = db.select().from(user).where(eq(user.id, id)).get();
    expect(result.username).toBe("john");
    expect(after?.name).toBe(before?.name);
    expect(after?.email).toBe(before?.email);
  } finally {
    deleteUsersWithUsername("john");
  }
});

test("completeProfile rejects a duplicate username", () => {
  // Claim a handle with one user, then try to take it from another.
  const _owner = insertTestUser("janedoe");
  const taker = insertTestUser("jane");
  try {
    let thrown: AppError | undefined;
    try {
      completeProfile(taker, {
        name: "Jane",
        email: "jane2@example.test",
        username: "janedoe"
      });
    } catch (e) {
      thrown = e as AppError;
    }
    expect(thrown?.body.violations?.[0]).toEqual({
      field: "username",
      message: "Username already taken"
    });
  } finally {
    deleteUsersWithUsername("janedoe");
    deleteUsersWithUsername("jane");
  }
});
