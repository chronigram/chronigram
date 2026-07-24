import { afterAll, expect, test } from "bun:test";
import { eq } from "drizzle-orm";

import { media, profiles, user } from "@/backend/db/schema";
import { db } from "@/backend/lib/db";
import { AppError } from "@/backend/lib/errors";
import {
  bootstrapAdminId,
  deleteUsersWithUsername,
  insertOwnedMedia,
  insertTestUser,
  isUsernameTaken
} from "@/backend/tests/helpers";
import { BOOTSTRAP_ADMIN_USERNAME } from "@/shared/bootstrap";

import {
  completeProfile,
  getUserByUsername,
  provisionUser,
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

test("public profiles exclude current-user fields", () => {
  const found = getUserByUsername("ADMIN");

  expect(found).toEqual({
    id: adminId,
    name: "Administrator",
    username: adminHandle,
    bio: null,
    avatar: null
  });
  expect("email" in found).toBe(false);
  expect("role" in found).toBe(false);
  expect("mustChangeCredentials" in found).toBe(false);
  expect("avatarMediaId" in found).toBe(false);
});

test("bootstrap provisioning creates an application-owned profile", () => {
  const profile = db
    .select()
    .from(profiles)
    .where(eq(profiles.userId, adminId))
    .get();

  expect(profile).toEqual({
    userId: adminId,
    username: adminHandle,
    bio: null,
    avatarMediaId: null
  });
});

test("provisionUser compensates the auth row when profile provisioning fails", async () => {
  const email = `bootstrap-conflict-${crypto.randomUUID()}@example.test`;

  await expect(
    provisionUser(
      {
        email,
        name: "Conflicting Bootstrap",
        password: "password123",
        role: "admin",
        authData: { isBootstrap: true, mustChangeCredentials: true }
      },
      {
        bootstrap: true,
        bootstrapUsername: BOOTSTRAP_ADMIN_USERNAME
      }
    )
  ).rejects.toThrow();

  expect(
    db.select().from(user).where(eq(user.email, email)).get()
  ).toBeUndefined();
});

test("provisionUser rejects a non-canonical bootstrap username", async () => {
  await expect(
    provisionUser(
      {
        email: `invalid-bootstrap-${crypto.randomUUID()}@example.test`,
        name: "Invalid Bootstrap",
        authData: { isBootstrap: true }
      },
      {
        bootstrap: true,
        bootstrapUsername: "api" as typeof BOOTSTRAP_ADMIN_USERNAME
      }
    )
  ).rejects.toThrow("Bootstrap provisioning requires username admin");
});

test("getUserByUsername throws notFound for a missing handle", () => {
  expect(() => getUserByUsername("nobody_here_123")).toThrow(AppError);
});

test("isUsernameTaken reports the admin handle as taken", () => {
  expect(isUsernameTaken("admin")).toBe(true);
  expect(isUsernameTaken("ADMIN")).toBe(true);
  expect(isUsernameTaken("definitely_free_handle_xyz")).toBe(false);
});

test("bootstrap admin can edit other fields while retaining admin username", () => {
  const before = db.select().from(user).where(eq(user.id, adminId)).get();
  if (!before) throw new Error("bootstrap admin not found");

  try {
    const updated = updateProfile(adminId, {
      name: "Administrator Updated",
      username: "ADMIN"
    });
    expect(updated.name).toBe("Administrator Updated");
    expect(updated.username).toBe("admin");
  } finally {
    db.update(user)
      .set({ name: before.name })
      .where(eq(user.id, adminId))
      .run();
  }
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

test("completeProfile rejects repeated setup after onboarding", () => {
  const id = insertTestUser("john");
  try {
    let thrown: AppError | undefined;
    try {
      completeProfile(id, {
        name: "John",
        email: "john-updated@example.test",
        username: "johnny"
      });
    } catch (e) {
      thrown = e as AppError;
    }

    expect(thrown?.status).toBe(409);
    expect(thrown?.message).toBe("Profile setup already completed");
  } finally {
    deleteUsersWithUsername("john");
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

test("updateProfile attaches an owned avatar through the media read boundary", () => {
  const id = insertTestUser("john");
  const mediaId = insertOwnedMedia(id);

  try {
    const updated = updateProfile(id, { avatarMediaId: mediaId });
    expect(updated.avatarMediaId).toBe(mediaId);
    expect(updated.avatar?.id).toBe(mediaId);
  } finally {
    db.delete(media).where(eq(media.id, mediaId)).run();
    deleteUsersWithUsername("john");
  }
});

test("updateProfile rejects an avatar not owned by the user through the boundary", () => {
  const owner = insertTestUser("janedoe");
  const taker = insertTestUser("jane");
  const mediaId = insertOwnedMedia(owner);

  try {
    let thrown: AppError | undefined;
    try {
      updateProfile(taker, { avatarMediaId: mediaId });
    } catch (e) {
      thrown = e as AppError;
    }
    expect(thrown?.status).toBe(400);
    expect(thrown?.body.violations?.[0]).toEqual({
      field: "avatarMediaId",
      message: "Avatar media not found or not owned by you"
    });
  } finally {
    db.delete(media).where(eq(media.id, mediaId)).run();
    deleteUsersWithUsername("janedoe");
    deleteUsersWithUsername("jane");
  }
});

test("getUserByUsername expands the avatar through the media read boundary", () => {
  const handle = "janedoe";
  const id = insertTestUser(handle);
  const mediaId = insertOwnedMedia(id);

  try {
    db.update(profiles)
      .set({ avatarMediaId: mediaId })
      .where(eq(profiles.userId, id))
      .run();

    const found = getUserByUsername(handle);
    expect(found.avatar?.id).toBe(mediaId);
    expect(found.avatar).toMatchObject({
      mimeType: "image/png",
      path: `ab/${mediaId}.png`
    });
    // Public projection must not leak the media id out of band.
    expect("avatarMediaId" in found).toBe(false);
  } finally {
    db.delete(media).where(eq(media.id, mediaId)).run();
    deleteUsersWithUsername(handle);
  }
});

test("completeProfile rejects a duplicate username", () => {
  // Claim a handle with one user, then try to take it from another.
  const _owner = insertTestUser("janedoe");
  const taker = insertTestUser("jane", { mustChangeCredentials: true });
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
