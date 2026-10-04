import { and, eq, isNotNull, ne } from "drizzle-orm";

import { media, profiles, user } from "@/backend/db/schema";
import { db } from "@/backend/lib/db";
import { normalizedEmailSchema, normalizeUsername } from "@/shared/users";

const ONE_PIXEL_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64"
);

export function onePixelPngBlob(): Blob {
  return new Blob([ONE_PIXEL_PNG], { type: "image/png" });
}

export function onePixelPngFile(): File {
  return new File([ONE_PIXEL_PNG], "pixel.png", { type: "image/png" });
}

// IHDR claims 20000×20000 (400 MP), far above MAX_PIXELS; Bun rejects it from
// the header before allocating, so the payload can stay empty.
const OVERSIZED_DIMENSIONS_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAATiAAAE4gCAIAAABsEtFuAAAAAElFTkSuQmCC",
  "base64"
);

export function oversizedDimensionsPngBlob(): Blob {
  return new Blob([OVERSIZED_DIMENSIONS_PNG], { type: "image/png" });
}

export function uniqueUsername(): string {
  return `route${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`;
}

export function bootstrapAdminId(): string {
  const row = db
    .select({ id: user.id })
    .from(user)
    .where(eq(user.isBootstrap, true))
    .get();
  if (!row) throw new Error("bootstrap admin not seeded; check preload");
  return row.id;
}

// Bypasses Better Auth's createUser so profile-edit tests can run on throwaway rows.
export function insertTestUser(
  handle: string,
  options: {
    mustChangeCredentials?: boolean;
    hasUserSetCredentials?: boolean;
  } = {}
): string {
  const id = crypto.randomUUID();
  db.insert(user)
    .values({
      id,
      name: "Test User",
      email: normalizedEmailSchema.parse(`${handle}@example.test`),
      emailVerified: false,
      mustChangeCredentials: options.mustChangeCredentials ?? false,
      hasUserSetCredentials: options.hasUserSetCredentials ?? false,
      createdAt: new Date(),
      updatedAt: new Date()
    })
    .run();
  db.insert(profiles).values({ userId: id, username: handle }).run();
  return id;
}

export function insertOwnedMedia(ownerId: string): string {
  const mediaId = crypto.randomUUID();
  db.insert(media)
    .values({
      id: mediaId,
      uploaderId: ownerId,
      path: `ab/${mediaId}.png`,
      mimeType: "image/png",
      sizeBytes: 10,
      width: 1,
      height: 1,
      variants: null,
      placeholder: null
    })
    .run();
  return mediaId;
}

// Test cleanup; skips the bootstrap admin (isBootstrap = true).
export function deleteUsersWithUsername(username: string): void {
  db.delete(user)
    .where(
      and(
        eq(
          user.id,
          db
            .select({ userId: profiles.userId })
            .from(profiles)
            .where(eq(profiles.username, username))
        ),
        ne(user.isBootstrap, true)
      )
    )
    .run();
}

export function isUsernameTaken(rawUsername: string): boolean {
  const username = normalizeUsername(rawUsername);
  const row = db
    .select({ userId: profiles.userId })
    .from(profiles)
    .where(and(eq(profiles.username, username), isNotNull(profiles.username)))
    .get();
  return Boolean(row);
}
