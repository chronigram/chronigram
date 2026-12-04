import { afterAll, expect, test } from "bun:test";
import { eq, inArray } from "drizzle-orm";

import {
  media,
  mediaCleanupJobs,
  postMedia,
  posts,
  profiles,
  user
} from "@/backend/db/schema";
import { auth } from "@/backend/lib/auth";
import { db } from "@/backend/lib/db";
import { AppError } from "@/backend/lib/errors";
import {
  bootstrapAdminId,
  deleteUsersWithUsername,
  insertOwnedMedia,
  insertTestUser,
  isUsernameTaken
} from "@/backend/tests/helpers";
import { signIn } from "@/backend/tests/route-harness";
import { BOOTSTRAP_ADMIN_USERNAME } from "@/shared/bootstrap";
import { normalizedEmailSchema, normalizeUsername } from "@/shared/users";

import {
  completeProfile,
  getCurrentUser,
  getUserSummaries,
  getUserByUsername,
  provisionUser,
  updateProfile,
  validateUsernameForAssignment
} from "./service";

const adminId = bootstrapAdminId();
const adminHandle = "admin";

async function provisionSetupUser(
  handle: string,
  password = "temp-pass-123"
): Promise<{ id: string; email: string }> {
  const email = normalizedEmailSchema.parse(`${handle}@example.test`);
  // Idempotent across failed runs (shared file-backed test DB).
  db.delete(user).where(eq(user.email, email)).run();
  const created = await provisionUser({
    email,
    name: "Setup User",
    password,
    authData: { mustChangeCredentials: true }
  });
  // Claim the handle so deleteUsersWithUsername can see the row.
  db.update(profiles)
    .set({ username: handle })
    .where(eq(profiles.userId, created.user.id))
    .run();
  return { id: created.user.id, email };
}

async function signInWorks(email: string, password: string): Promise<boolean> {
  try {
    await auth.api.signInEmail({ body: { email, password } });
    return true;
  } catch {
    return false;
  }
}

// changePassword resolves the session from headers, like the HTTP route does.
// The session cookie is signed, so go through a real sign-in for the header.
async function sessionHeaders(
  email: string,
  password: string
): Promise<Headers> {
  const cookie = await signIn(email, password);
  return new Headers({ cookie });
}

afterAll(() => {
  // Never delete the seeded bootstrap admin row. Only clean up test users that
  // claimed a handle we introduced.
  for (const h of ["jane", "john", "janedoe"]) deleteUsersWithUsername(h);
});

test("normalizeUsername trims and lowercases without assignment validation", () => {
  expect(normalizeUsername(" Jane ")).toBe("jane");
  expect(normalizeUsername(" NOT A VALID HANDLE ")).toBe("not a valid handle");
});

test("normalizedEmailSchema validates, trims, and lowercases addresses", () => {
  expect(normalizedEmailSchema.parse(" John.Doe@Example.TEST ")).toBe(
    "john.doe@example.test"
  );
});

test("validateUsernameForAssignment normalizes valid handles", () => {
  expect(validateUsernameForAssignment("Jane")).toBe("jane");
  expect(validateUsernameForAssignment("  jane_doe  ")).toBe("jane_doe");
  expect(validateUsernameForAssignment("a1b2c3")).toBe("a1b2c3");
});

test("validateUsernameForAssignment rejects bad formats and reserved words", () => {
  // Format violations
  for (const bad of [
    "ab",
    "1abc",
    "_abc",
    "Jane Doe",
    "abc!",
    "a".repeat(31)
  ]) {
    expect(() => validateUsernameForAssignment(bad)).toThrow(AppError);
  }
  // Reserved — field-scoped message lives in body.violations
  for (const bad of ["api", "Admin"]) {
    let thrown: AppError | undefined;
    try {
      validateUsernameForAssignment(bad);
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
    avatar: null,
    createdAt: expect.any(String)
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
    avatarMediaId: null,
    letterboxStyle: "transparent",
    autoEmbedGifs: true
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

test("getUserByUsername treats malformed names as ordinary missing profiles", () => {
  for (const username of ["ab", "not a handle!", "api"]) {
    let thrown: AppError | undefined;
    try {
      getUserByUsername(username);
    } catch (error) {
      thrown = error as AppError;
    }
    expect(thrown?.status).toBe(404);
  }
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

test("updateProfile normalizes usernames before assignment", () => {
  const id = insertTestUser("janedoe");
  try {
    const updated = updateProfile(id, { username: "  Jane_Doe  " });
    expect(updated.username).toBe("jane_doe");
  } finally {
    deleteUsersWithUsername("janedoe");
    deleteUsersWithUsername("jane_doe");
  }
});

test("updateProfile resets email verification only when email changes", () => {
  const id = insertTestUser("john");
  try {
    db.update(user).set({ emailVerified: true }).where(eq(user.id, id)).run();

    const caseOnly = updateProfile(id, { email: "JOHN@EXAMPLE.TEST" });
    expect(caseOnly.email).toBe("john@example.test");
    expect(caseOnly.emailVerified).toBe(true);

    const updated = updateProfile(id, { email: "john-new@example.test" });
    expect(updated.email).toBe("john-new@example.test");
    expect(updated.emailVerified).toBe(false);
  } finally {
    deleteUsersWithUsername("john");
  }
});

test("updateProfile rejects a duplicate email with a field conflict", () => {
  const owner = insertTestUser("janedoe");
  const taker = insertTestUser("jane");
  try {
    const ownerEmail = db
      .select({ email: user.email })
      .from(user)
      .where(eq(user.id, owner))
      .get()?.email;
    if (!ownerEmail) throw new Error("email fixture missing");

    let thrown: AppError | undefined;
    try {
      updateProfile(taker, { email: ownerEmail.toUpperCase() });
    } catch (error) {
      thrown = error as AppError;
    }
    expect(thrown?.status).toBe(409);
    expect(thrown?.body.violations?.[0]).toEqual({
      field: "email",
      message: "Email already in use"
    });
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

test("completeProfile rejects repeated setup after onboarding", async () => {
  const id = insertTestUser("john");
  try {
    let thrown: AppError | undefined;
    try {
      await completeProfile(
        id,
        {
          name: "John",
          email: "john-updated@example.test",
          username: "johnny"
        },
        new Headers()
      );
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

test("updateProfile retiring replaced avatar deletes old row and enqueues cleanup job", () => {
  const id = insertTestUser("avatarreplace");
  const oldMediaId = crypto.randomUUID();
  const origKey = `ab/${oldMediaId}.png`;
  const thumbKey = `ab/${oldMediaId}-thumb.webp`;
  const smallKey = `ab/${oldMediaId}-small.webp`;

  db.insert(media)
    .values({
      id: oldMediaId,
      uploaderId: id,
      path: origKey,
      mimeType: "image/png",
      sizeBytes: 100,
      variants: { thumb: thumbKey, small: smallKey }
    })
    .run();

  const newMediaId = insertOwnedMedia(id);

  try {
    updateProfile(id, { avatarMediaId: oldMediaId });

    const updated = updateProfile(id, { avatarMediaId: newMediaId });
    expect(updated.avatarMediaId).toBe(newMediaId);

    const profileRow = db
      .select({ avatarMediaId: profiles.avatarMediaId })
      .from(profiles)
      .where(eq(profiles.userId, id))
      .get();
    expect(profileRow?.avatarMediaId).toBe(newMediaId);

    const oldRow = db
      .select()
      .from(media)
      .where(eq(media.id, oldMediaId))
      .get();
    expect(oldRow).toBeUndefined();

    const newRow = db
      .select()
      .from(media)
      .where(eq(media.id, newMediaId))
      .get();
    expect(newRow).toBeDefined();

    const job = db
      .select()
      .from(mediaCleanupJobs)
      .where(eq(mediaCleanupJobs.mediaId, oldMediaId))
      .get();
    expect(job).toBeDefined();
    expect(job?.state).toBe("pending");
    expect(job?.objectKeys).toEqual([origKey, thumbKey, smallKey]);
  } finally {
    db.delete(mediaCleanupJobs)
      .where(eq(mediaCleanupJobs.mediaId, oldMediaId))
      .run();
    db.delete(media)
      .where(inArray(media.id, [oldMediaId, newMediaId]))
      .run();
    deleteUsersWithUsername("avatarreplace");
  }
});

test("updateProfile removing avatar to null deletes old row and enqueues cleanup job", () => {
  const id = insertTestUser("avatarremove");
  const oldMediaId = crypto.randomUUID();
  const origKey = `ab/${oldMediaId}.png`;
  const thumbKey = `ab/${oldMediaId}-thumb.webp`;
  const smallKey = `ab/${oldMediaId}-small.webp`;

  db.insert(media)
    .values({
      id: oldMediaId,
      uploaderId: id,
      path: origKey,
      mimeType: "image/png",
      sizeBytes: 100,
      variants: { thumb: thumbKey, small: smallKey }
    })
    .run();

  try {
    updateProfile(id, { avatarMediaId: oldMediaId });

    const updated = updateProfile(id, { avatarMediaId: null });
    expect(updated.avatarMediaId).toBeNull();

    const profileRow = db
      .select({ avatarMediaId: profiles.avatarMediaId })
      .from(profiles)
      .where(eq(profiles.userId, id))
      .get();
    expect(profileRow?.avatarMediaId).toBeNull();

    const oldRow = db
      .select()
      .from(media)
      .where(eq(media.id, oldMediaId))
      .get();
    expect(oldRow).toBeUndefined();

    const job = db
      .select()
      .from(mediaCleanupJobs)
      .where(eq(mediaCleanupJobs.mediaId, oldMediaId))
      .get();
    expect(job).toBeDefined();
    expect(job?.state).toBe("pending");
    expect(job?.objectKeys).toEqual([origKey, thumbKey, smallKey]);
  } finally {
    db.delete(mediaCleanupJobs)
      .where(eq(mediaCleanupJobs.mediaId, oldMediaId))
      .run();
    db.delete(media).where(eq(media.id, oldMediaId)).run();
    deleteUsersWithUsername("avatarremove");
  }
});

test("updateProfile with same avatarMediaId retires nothing", () => {
  const id = insertTestUser("avatarsame");
  const mediaId = insertOwnedMedia(id);

  try {
    updateProfile(id, { avatarMediaId: mediaId });

    const updated = updateProfile(id, { avatarMediaId: mediaId });
    expect(updated.avatarMediaId).toBe(mediaId);

    const mediaRow = db.select().from(media).where(eq(media.id, mediaId)).get();
    expect(mediaRow).toBeDefined();

    const job = db
      .select()
      .from(mediaCleanupJobs)
      .where(eq(mediaCleanupJobs.mediaId, mediaId))
      .get();
    expect(job).toBeUndefined();
  } finally {
    db.delete(mediaCleanupJobs)
      .where(eq(mediaCleanupJobs.mediaId, mediaId))
      .run();
    db.delete(media).where(eq(media.id, mediaId)).run();
    deleteUsersWithUsername("avatarsame");
  }
});

test("updateProfile with absent avatarMediaId retires nothing", () => {
  const id = insertTestUser("avatarabsent");
  const mediaId = insertOwnedMedia(id);

  try {
    updateProfile(id, { avatarMediaId: mediaId });

    const updated = updateProfile(id, { bio: "brand new bio" });
    expect(updated.avatarMediaId).toBe(mediaId);
    expect(updated.bio).toBe("brand new bio");

    const mediaRow = db.select().from(media).where(eq(media.id, mediaId)).get();
    expect(mediaRow).toBeDefined();

    const job = db
      .select()
      .from(mediaCleanupJobs)
      .where(eq(mediaCleanupJobs.mediaId, mediaId))
      .get();
    expect(job).toBeUndefined();
  } finally {
    db.delete(mediaCleanupJobs)
      .where(eq(mediaCleanupJobs.mediaId, mediaId))
      .run();
    db.delete(media).where(eq(media.id, mediaId)).run();
    deleteUsersWithUsername("avatarabsent");
  }
});

test("updateProfile keeps old avatar when still referenced by postMedia", () => {
  const id = insertTestUser("avatarpost");
  const oldMediaId = insertOwnedMedia(id);
  const newMediaId = insertOwnedMedia(id);
  const postId = crypto.randomUUID();

  try {
    updateProfile(id, { avatarMediaId: oldMediaId });

    db.insert(posts)
      .values({
        id: postId,
        authorId: id,
        caption: "Post referencing old avatar"
      })
      .run();
    db.insert(postMedia)
      .values({
        postId,
        mediaId: oldMediaId,
        position: 0
      })
      .run();

    const updated = updateProfile(id, { avatarMediaId: newMediaId });
    expect(updated.avatarMediaId).toBe(newMediaId);

    // Old media row is kept because postMedia references it
    const oldMediaRow = db
      .select()
      .from(media)
      .where(eq(media.id, oldMediaId))
      .get();
    expect(oldMediaRow).toBeDefined();

    const job = db
      .select()
      .from(mediaCleanupJobs)
      .where(eq(mediaCleanupJobs.mediaId, oldMediaId))
      .get();
    expect(job).toBeUndefined();
  } finally {
    db.delete(postMedia).where(eq(postMedia.postId, postId)).run();
    db.delete(posts).where(eq(posts.id, postId)).run();
    db.delete(mediaCleanupJobs)
      .where(eq(mediaCleanupJobs.mediaId, oldMediaId))
      .run();
    db.delete(media)
      .where(inArray(media.id, [oldMediaId, newMediaId]))
      .run();
    deleteUsersWithUsername("avatarpost");
  }
});

test("failed PATCH (username conflict) rolls back retirement completely: row present, profile unchanged, no job", () => {
  const _owner = insertTestUser("avatarcf1");
  const taker = insertTestUser("avatarcf2");
  const oldMediaId = insertOwnedMedia(taker);
  const newMediaId = insertOwnedMedia(taker);

  try {
    updateProfile(taker, { avatarMediaId: oldMediaId });

    let thrown: AppError | undefined;
    try {
      updateProfile(taker, {
        username: "avatarcf1",
        avatarMediaId: newMediaId
      });
    } catch (e) {
      thrown = e as AppError;
    }
    expect(thrown?.status).toBe(409);
    expect(thrown?.body.violations?.[0]).toMatchObject({
      field: "username",
      message: "Username already taken"
    });

    const oldMediaRow = db
      .select()
      .from(media)
      .where(eq(media.id, oldMediaId))
      .get();
    expect(oldMediaRow).toBeDefined();

    const profile = db
      .select()
      .from(profiles)
      .where(eq(profiles.userId, taker))
      .get();
    expect(profile?.avatarMediaId).toBe(oldMediaId);
    expect(profile?.username).toBe("avatarcf2");

    const job = db
      .select()
      .from(mediaCleanupJobs)
      .where(eq(mediaCleanupJobs.mediaId, oldMediaId))
      .get();
    expect(job).toBeUndefined();
  } finally {
    db.delete(mediaCleanupJobs)
      .where(eq(mediaCleanupJobs.mediaId, oldMediaId))
      .run();
    db.delete(media)
      .where(inArray(media.id, [oldMediaId, newMediaId]))
      .run();
    deleteUsersWithUsername("avatarcf1");
    deleteUsersWithUsername("avatarcf2");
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

test("completeProfile rejects a duplicate username", async () => {
  // Claim a handle with one user, then try to take it from another. The
  // availability check runs before the credential step, so nothing commits.
  const _owner = insertTestUser("janedoe");
  const taker = insertTestUser("jane", { mustChangeCredentials: true });
  try {
    let thrown: AppError | undefined;
    try {
      await completeProfile(
        taker,
        {
          name: "Jane",
          email: "jane2@example.test",
          username: "janedoe"
        },
        new Headers()
      );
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

test("getUserSummaries resolves a batch of ids with usernames and avatars", () => {
  const janeId = insertTestUser("jane");
  const johnId = insertTestUser("john");
  const mediaId = insertOwnedMedia(janeId);

  try {
    db.update(profiles)
      .set({ avatarMediaId: mediaId })
      .where(eq(profiles.userId, janeId))
      .run();

    const authors = getUserSummaries([janeId, johnId, janeId]);
    expect(authors.size).toBe(2);
    expect(authors.get(janeId)).toMatchObject({
      id: janeId,
      username: "jane",
      avatar: { id: mediaId }
    });
    expect(authors.get(johnId)).toEqual({
      id: johnId,
      name: "Test User",
      username: "john",
      avatar: null
    });
  } finally {
    db.delete(media).where(eq(media.id, mediaId)).run();
    deleteUsersWithUsername("jane");
    deleteUsersWithUsername("john");
  }
});

test("getUserSummaries leaves unknown ids out of the map and nulls missing usernames", () => {
  const janeId = insertTestUser("jane");
  const johnId = insertTestUser("john");

  try {
    // insertTestUser always sets a username; clear it for the degradation path.
    db.update(profiles)
      .set({ username: null })
      .where(eq(profiles.userId, johnId))
      .run();

    const authors = getUserSummaries([janeId, johnId, "no-such-user"]);
    expect(authors.size).toBe(2);
    expect(authors.get("no-such-user")).toBeUndefined();
    expect(authors.get(johnId)).toEqual({
      id: johnId,
      name: "Test User",
      username: null,
      avatar: null
    });
  } finally {
    db.delete(user).where(eq(user.id, johnId)).run();
    deleteUsersWithUsername("jane");
  }
});

test("completeProfile updates account and profile atomically", async () => {
  // hasUserSetCredentials = true models an invited member who already chose a
  // password: setup is profile-only.
  const id = insertTestUser("john", {
    mustChangeCredentials: true,
    hasUserSetCredentials: true
  });
  try {
    db.update(user).set({ emailVerified: true }).where(eq(user.id, id)).run();

    const updated = await completeProfile(
      id,
      {
        name: "John Updated",
        email: "JOHN-SETUP@EXAMPLE.TEST",
        username: "  John_Setup  ",
        bio: "ready"
      },
      new Headers()
    );

    expect(updated).toMatchObject({
      name: "John Updated",
      email: "john-setup@example.test",
      emailVerified: false,
      mustChangeCredentials: false,
      requiresCredentialChange: false,
      username: "john_setup",
      bio: "ready"
    });
  } finally {
    deleteUsersWithUsername("john");
    deleteUsersWithUsername("john_setup");
  }
});

test("completeProfile replaces a temp credential and stays retriable on failure", async () => {
  const { id, email } = await provisionSetupUser("setupcred");
  try {
    // Wrong current password: nothing commits, onboarding stays incomplete.
    let thrown: AppError | undefined;
    try {
      await completeProfile(
        id,
        {
          name: "Setup Cred",
          email,
          username: "setupcred",
          credential: {
            currentPassword: "wrong-password",
            newPassword: "chosen-pass-456"
          }
        },
        await sessionHeaders(email, "temp-pass-123")
      );
    } catch (e) {
      thrown = e as AppError;
    }
    expect(thrown?.status).toBe(400);
    expect(thrown?.body.violations?.[0]).toMatchObject({
      field: "currentPassword"
    });
    expect(
      db.select().from(user).where(eq(user.id, id)).get()?.mustChangeCredentials
    ).toBe(true);
    expect(await signInWorks(email, "temp-pass-123")).toBe(true);

    // Retry with the right current password completes the whole flow.
    const updated = await completeProfile(
      id,
      {
        name: "Setup Cred",
        email,
        username: "setupcred",
        credential: {
          currentPassword: "temp-pass-123",
          newPassword: "chosen-pass-456"
        }
      },
      await sessionHeaders(email, "temp-pass-123")
    );

    expect(updated.mustChangeCredentials).toBe(false);
    expect(updated.requiresCredentialChange).toBe(false);
    expect(
      db.select().from(user).where(eq(user.id, id)).get()?.hasUserSetCredentials
    ).toBe(true);
    expect(await signInWorks(email, "temp-pass-123")).toBe(false);
    expect(await signInWorks(email, "chosen-pass-456")).toBe(true);
  } finally {
    deleteUsersWithUsername("setupcred");
  }
});

test("completeProfile rejects re-entering the current credential as the new password", async () => {
  const { id, email } = await provisionSetupUser("setupsame");
  try {
    let thrown: AppError | undefined;
    try {
      await completeProfile(
        id,
        {
          name: "Setup Same",
          email,
          username: "setupsame",
          credential: {
            currentPassword: "temp-pass-123",
            newPassword: "temp-pass-123"
          }
        },
        await sessionHeaders(email, "temp-pass-123")
      );
    } catch (e) {
      thrown = e as AppError;
    }
    expect(thrown?.status).toBe(400);
    expect(thrown?.body.violations?.[0]).toMatchObject({
      field: "newPassword"
    });
    expect(
      db.select().from(user).where(eq(user.id, id)).get()?.mustChangeCredentials
    ).toBe(true);
    expect(await signInWorks(email, "temp-pass-123")).toBe(true);
  } finally {
    deleteUsersWithUsername("setupsame");
  }
});

test("completeProfile requires the credential section while the credential is not self-chosen", async () => {
  const { id, email } = await provisionSetupUser("setupmissing");
  try {
    let thrown: AppError | undefined;
    try {
      await completeProfile(
        id,
        { name: "Setup Missing", email, username: "setupmissing" },
        await sessionHeaders(email, "temp-pass-123")
      );
    } catch (e) {
      thrown = e as AppError;
    }
    expect(thrown?.status).toBe(400);
    expect(thrown?.body.violations?.[0]).toMatchObject({
      field: "newPassword"
    });
  } finally {
    deleteUsersWithUsername("setupmissing");
  }
});

test("completeProfile rejects a credential section once the user chose their own", async () => {
  const { id, email } = await provisionSetupUser("setupchosen");
  db.update(user)
    .set({ hasUserSetCredentials: true })
    .where(eq(user.id, id))
    .run();
  try {
    let thrown: AppError | undefined;
    try {
      await completeProfile(
        id,
        {
          name: "Setup Chosen",
          email,
          username: "setupchosen",
          credential: {
            currentPassword: "temp-pass-123",
            newPassword: "another-pass-789"
          }
        },
        await sessionHeaders(email, "temp-pass-123")
      );
    } catch (e) {
      thrown = e as AppError;
    }
    expect(thrown?.status).toBe(400);
    expect(thrown?.body.violations?.[0]).toMatchObject({
      field: "newPassword"
    });
  } finally {
    deleteUsersWithUsername("setupchosen");
  }
});

test("completeProfile lets a member retain a reserved system-owned username", async () => {
  const { id, email } = await provisionSetupUser("setupkeep");
  // Reserved handles are only ever seeded onto profiles, never assigned.
  db.update(profiles)
    .set({ username: "setup" })
    .where(eq(profiles.userId, id))
    .run();
  // Username retention only; the credential is already self-chosen.
  db.update(user)
    .set({ hasUserSetCredentials: true })
    .where(eq(user.id, id))
    .run();
  try {
    const updated = await completeProfile(
      id,
      { name: "Setup Keep", email, username: "  SETUP  " },
      new Headers()
    );
    expect(updated.username).toBe("setup");
  } finally {
    deleteUsersWithUsername("setup");
    deleteUsersWithUsername("setupkeep");
  }
});

test("getCurrentUser normalizes comma-separated roles such as 'user,admin' to 'admin'", async () => {
  const { id } = await provisionSetupUser("multiroleuser");
  db.update(user).set({ role: "user,admin" }).where(eq(user.id, id)).run();

  try {
    const current = getCurrentUser(id);
    expect(current.role).toBe("admin");
  } finally {
    deleteUsersWithUsername("multiroleuser");
  }
});

test("updateProfile updates letterboxStyle", () => {
  const id = insertTestUser("lbuser");
  try {
    const updated = updateProfile(id, { letterboxStyle: "blur" });
    expect(updated.letterboxStyle).toBe("blur");

    const profileRow = db
      .select({ letterboxStyle: profiles.letterboxStyle })
      .from(profiles)
      .where(eq(profiles.userId, id))
      .get();
    expect(profileRow?.letterboxStyle).toBe("blur");

    const fetched = getCurrentUser(id);
    expect(fetched.letterboxStyle).toBe("blur");
  } finally {
    deleteUsersWithUsername("lbuser");
  }
});

test("getCurrentUser defaults autoEmbedGifs to true", () => {
  const id = insertTestUser("gifdefault");
  try {
    expect(getCurrentUser(id).autoEmbedGifs).toBe(true);
  } finally {
    deleteUsersWithUsername("gifdefault");
  }
});

test("updateProfile persists autoEmbedGifs", () => {
  const id = insertTestUser("gifuser");
  try {
    const updated = updateProfile(id, { autoEmbedGifs: false });
    expect(updated.autoEmbedGifs).toBe(false);

    const profileRow = db
      .select({ autoEmbedGifs: profiles.autoEmbedGifs })
      .from(profiles)
      .where(eq(profiles.userId, id))
      .get();
    expect(profileRow?.autoEmbedGifs).toBe(false);

    expect(getCurrentUser(id).autoEmbedGifs).toBe(false);
    expect(updateProfile(id, { autoEmbedGifs: true }).autoEmbedGifs).toBe(true);
  } finally {
    deleteUsersWithUsername("gifuser");
  }
});

test("updateProfile rejects a non-boolean autoEmbedGifs", () => {
  const id = insertTestUser("gifinvalid");
  try {
    let thrown: AppError | undefined;
    try {
      updateProfile(id, { autoEmbedGifs: "nope" as any });
    } catch (e) {
      thrown = e as AppError;
    }
    expect(thrown?.status).toBe(400);
    expect(thrown?.body.violations?.[0]).toMatchObject({
      field: "autoEmbedGifs"
    });
  } finally {
    deleteUsersWithUsername("gifinvalid");
  }
});

test("updateProfile rejects an invalid letterboxStyle enum value", () => {
  const id = insertTestUser("lbinvalid");
  try {
    let thrown: AppError | undefined;
    try {
      updateProfile(id, { letterboxStyle: "invalid" as any });
    } catch (e) {
      thrown = e as AppError;
    }
    expect(thrown?.status).toBe(400);
    expect(thrown?.body.violations?.[0]).toMatchObject({
      field: "letterboxStyle"
    });
  } finally {
    deleteUsersWithUsername("lbinvalid");
  }
});

test("getCurrentUser enforces the profile invariant when the profile row is missing", () => {
  const id = insertTestUser("noprofileuser");
  db.delete(profiles).where(eq(profiles.userId, id)).run();

  try {
    expect(() => getCurrentUser(id)).toThrow("Profile invariant violated");
  } finally {
    db.delete(user).where(eq(user.id, id)).run();
  }
});
