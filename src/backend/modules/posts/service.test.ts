import { afterAll, expect, test } from "bun:test";
import { asc, eq } from "drizzle-orm";

import {
  media,
  mediaCleanupJobs,
  postMedia,
  posts,
  profiles,
  user
} from "@/backend/db/schema";
import { db } from "@/backend/lib/db";
import { AppError } from "@/backend/lib/errors";
import { addReaction } from "@/backend/modules/reactions/service";
import {
  deleteUsersWithUsername,
  insertOwnedMedia,
  insertTestUser
} from "@/backend/tests/helpers";
import { CAPTION_MESSAGE } from "@/shared/posts";

import { CreatePostBodySchema } from "./model";
import {
  createPost,
  deletePost,
  getPost,
  listPostsByAuthor,
  listTimeline
} from "./service";

const HANDLES = [
  "postauthor",
  "postreader",
  "postother",
  "griduser",
  "feeduser",
  "feedother"
];

afterAll(() => {
  // User deletes cascade posts, post_media and their uploads.
  for (const handle of HANDLES) deleteUsersWithUsername(handle);
});

function expectAppError(fn: () => unknown): AppError {
  try {
    fn();
  } catch (error) {
    return error as AppError;
  }
  throw new Error("expected the call to throw");
}

test("createPost links owned uploads in submit order and returns the cover", () => {
  const authorId = insertTestUser("postauthor");
  const first = insertOwnedMedia(authorId);
  const second = insertOwnedMedia(authorId);

  try {
    const view = createPost(authorId, {
      caption: "sunset walk",
      mediaIds: [second, first]
    });

    expect(view.caption).toBe("sunset walk");
    expect(view.mediaCount).toBe(2);
    expect(view.cover.id).toBe(second);
    expect(view.reactions).toEqual([]);
    expect(typeof view.createdAt).toBe("string");

    const links = db
      .select()
      .from(postMedia)
      .where(eq(postMedia.postId, view.id))
      .orderBy(asc(postMedia.position))
      .all();
    expect(links.map(link => [link.mediaId, link.position])).toEqual([
      [second, 0],
      [first, 1]
    ]);
    expect(
      db.select().from(posts).where(eq(posts.id, view.id)).get()?.authorId
    ).toBe(authorId);
  } finally {
    deleteUsersWithUsername("postauthor");
  }
});

test("createPost rejects media uploaded by someone else", () => {
  const authorId = insertTestUser("postauthor");
  const otherId = insertTestUser("postother");
  const own = insertOwnedMedia(authorId);
  const theirs = insertOwnedMedia(otherId);

  try {
    const thrown = expectAppError(() =>
      createPost(authorId, { caption: "", mediaIds: [own, theirs] })
    );
    expect(thrown.status).toBe(400);
    expect(thrown.body.violations?.[0]).toEqual({
      field: "mediaIds",
      message: "All photos must be uploaded by you"
    });
  } finally {
    deleteUsersWithUsername("postauthor");
    deleteUsersWithUsername("postother");
  }
});

test("createPost rejects an unknown media id", () => {
  const authorId = insertTestUser("postauthor");

  try {
    const thrown = expectAppError(() =>
      createPost(authorId, { caption: "", mediaIds: ["no-such-media"] })
    );
    expect(thrown.status).toBe(400);
    expect(thrown.body.violations?.[0]?.field).toBe("mediaIds");
  } finally {
    deleteUsersWithUsername("postauthor");
  }
});

test("the create-post schema bounds photos and caption", () => {
  expect(
    CreatePostBodySchema.safeParse({ caption: "", mediaIds: [] }).success
  ).toBe(false);
  expect(
    CreatePostBodySchema.safeParse({
      caption: "",
      mediaIds: Array.from({ length: 11 }, (_, i) => `m${i}`)
    }).success
  ).toBe(false);
  expect(
    CreatePostBodySchema.safeParse({ caption: "", mediaIds: ["m1", "m1"] })
      .success
  ).toBe(false);

  const caption = CreatePostBodySchema.safeParse({
    caption: "x".repeat(2201),
    mediaIds: ["m1"]
  });
  expect(caption.success).toBe(false);
  if (!caption.success) {
    expect(caption.error.issues[0]?.message).toBe(CAPTION_MESSAGE);
  }

  expect(
    CreatePostBodySchema.safeParse({ caption: "", mediaIds: ["m1", "m2"] })
      .success
  ).toBe(true);
});

test("getPost returns the ordered media list and author", () => {
  const authorId = insertTestUser("postauthor");
  const first = insertOwnedMedia(authorId);
  const second = insertOwnedMedia(authorId);

  try {
    const view = createPost(authorId, {
      caption: "detail me",
      mediaIds: [second, first]
    });
    const detail = getPost(view.id, authorId);

    expect(detail.id).toBe(view.id);
    expect(detail.caption).toBe("detail me");
    expect(detail.media.map(item => item.id)).toEqual([second, first]);
    expect(detail.author).toMatchObject({
      id: authorId,
      username: "postauthor",
      avatar: null
    });
  } finally {
    deleteUsersWithUsername("postauthor");
  }
});

test("getPost resolves an author whose profile has no username", () => {
  const authorId = insertTestUser("postauthor");
  // insertTestUser always sets a username; clear it for the degradation path.
  db.update(profiles)
    .set({ username: null })
    .where(eq(profiles.userId, authorId))
    .run();
  const mediaId = insertOwnedMedia(authorId);

  try {
    const view = createPost(authorId, { caption: "", mediaIds: [mediaId] });
    expect(getPost(view.id, authorId).author).toMatchObject({
      id: authorId,
      username: null,
      avatar: null
    });
  } finally {
    db.delete(user).where(eq(user.id, authorId)).run();
  }
});

test("getPost throws for an unknown id", () => {
  expect(expectAppError(() => getPost("no-such-post", "viewer")).status).toBe(
    404
  );
});

test("getPost throws when cascade has stripped all media", () => {
  const authorId = insertTestUser("postauthor");
  const postId = crypto.randomUUID();
  db.insert(posts)
    .values({ id: postId, authorId, caption: "", createdAt: new Date() })
    .run();

  try {
    expect(expectAppError(() => getPost(postId, authorId)).status).toBe(404);
  } finally {
    deleteUsersWithUsername("postauthor");
  }
});

function insertDatedPost(
  authorId: string,
  createdAt: Date,
  mediaIds: string[]
): string {
  const id = crypto.randomUUID();
  db.insert(posts).values({ id, authorId, caption: "", createdAt }).run();
  db.insert(postMedia)
    .values(
      mediaIds.map((mediaId, position) => ({ postId: id, mediaId, position }))
    )
    .run();
  return id;
}

test("listPostsByAuthor pages newest-first with covers and totals", () => {
  const authorId = insertTestUser("griduser");
  const m1 = insertOwnedMedia(authorId);
  const m2 = insertOwnedMedia(authorId);
  const m3 = insertOwnedMedia(authorId);
  const base = new Date("2026-01-01T00:00:00Z").getTime();
  const oldest = insertDatedPost(authorId, new Date(base), [m3]);
  const middle = insertDatedPost(authorId, new Date(base + 1000), [m2]);
  const newest = insertDatedPost(authorId, new Date(base + 2000), [m1, m2]);

  try {
    const firstPage = listPostsByAuthor("griduser", { limit: 2 }, authorId);
    expect(firstPage.total).toBe(3);
    expect(firstPage.items.map(item => item.id)).toEqual([newest, middle]);
    expect(firstPage.items[0]).toMatchObject({
      mediaCount: 2,
      cover: { id: m1 }
    });
    expect(firstPage.items[1]).toMatchObject({
      mediaCount: 1,
      cover: { id: m2 }
    });
    expect(typeof firstPage.nextCursor).toBe("string");

    const secondPage = listPostsByAuthor(
      "griduser",
      {
        limit: 2,
        cursor: firstPage.nextCursor
      },
      authorId
    );
    expect(secondPage.items.map(item => item.id)).toEqual([oldest]);
    expect(secondPage.total).toBe(3);
    expect(secondPage.nextCursor).toBeUndefined();
  } finally {
    deleteUsersWithUsername("griduser");
  }
});

test("listPostsByAuthor breaks createdAt ties by id descending", () => {
  const authorId = insertTestUser("griduser");
  const m1 = insertOwnedMedia(authorId);
  const at = new Date("2026-02-01T00:00:00Z");
  const a = insertDatedPost(authorId, at, [m1]);
  const b = insertDatedPost(authorId, at, [m1]);
  const expected = [a, b].sort((x, y) => (x > y ? -1 : 1));

  try {
    const page = listPostsByAuthor("griduser", {}, authorId);
    expect(page.items.map(item => item.id)).toEqual(expected);
  } finally {
    deleteUsersWithUsername("griduser");
  }
});

test("listPostsByAuthor resolves the handle case-insensitively", () => {
  const authorId = insertTestUser("griduser");
  const m1 = insertOwnedMedia(authorId);
  insertDatedPost(authorId, new Date(), [m1]);

  try {
    expect(listPostsByAuthor("GRIDUSER", {}, authorId).total).toBe(1);
  } finally {
    deleteUsersWithUsername("griduser");
  }
});

test("listPostsByAuthor throws for unknown authors and malformed cursors", () => {
  const authorId = insertTestUser("griduser");
  const m1 = insertOwnedMedia(authorId);
  insertDatedPost(authorId, new Date(), [m1]);

  try {
    expect(
      expectAppError(() => listPostsByAuthor("nobody_here", {}, authorId))
        .status
    ).toBe(404);
    for (const cursor of ["!!!", "not-base64url-json", "e30="]) {
      expect(
        expectAppError(() =>
          listPostsByAuthor("griduser", { cursor }, authorId)
        ).status
      ).toBe(400);
    }
  } finally {
    deleteUsersWithUsername("griduser");
  }
});

// Timeline fixtures are dated in 2027: the feed lists every post in the shared
// test DB, and future-dated rows always sort ahead of anything else present.
test("listTimeline interleaves all members newest-first with covers, authors and totals", () => {
  const firstId = insertTestUser("feeduser");
  const secondId = insertTestUser("feedother");
  const m1 = insertOwnedMedia(firstId);
  const m2 = insertOwnedMedia(secondId);
  const totalBefore = listTimeline({ limit: 1 }, firstId).total;
  const base = new Date("2027-01-01T00:00:00Z").getTime();
  const oldest = insertDatedPost(firstId, new Date(base), [m2]);
  const middle = insertDatedPost(secondId, new Date(base + 1000), [m2]);
  const newest = insertDatedPost(firstId, new Date(base + 2000), [m1, m2]);

  try {
    const page = listTimeline({ limit: 3 }, firstId);
    expect(page.items.map(item => item.id)).toEqual([newest, middle, oldest]);
    expect(page.total).toBe(totalBefore + 3);
    expect(page.items[0]).toMatchObject({
      mediaCount: 2,
      cover: { id: m1 },
      author: { id: firstId, username: "feeduser" }
    });
    expect(page.items[1]).toMatchObject({
      mediaCount: 1,
      cover: { id: m2 },
      author: { id: secondId, username: "feedother" }
    });
  } finally {
    deleteUsersWithUsername("feeduser");
    deleteUsersWithUsername("feedother");
  }
});

test("listTimeline chains cursor pages until exhausted without repeats", () => {
  const authorId = insertTestUser("feeduser");
  const m1 = insertOwnedMedia(authorId);
  const base = new Date("2027-01-01T00:00:00Z").getTime();
  const oldest = insertDatedPost(authorId, new Date(base), [m1]);
  const middle = insertDatedPost(authorId, new Date(base + 1000), [m1]);
  const newest = insertDatedPost(authorId, new Date(base + 2000), [m1]);

  try {
    const seen: string[] = [];
    const firstPage = listTimeline({ limit: 2 }, authorId);
    seen.push(...firstPage.items.map(item => item.id));
    let cursor = firstPage.nextCursor;
    for (let guard = 0; cursor && guard < 50; guard += 1) {
      const page = listTimeline({ limit: 2, cursor }, authorId);
      seen.push(...page.items.map(item => item.id));
      cursor = page.nextCursor;
    }
    expect(cursor).toBeUndefined();
    expect(new Set(seen).size).toBe(seen.length);
    expect(seen).toContain(newest);
    expect(seen).toContain(middle);
    expect(seen).toContain(oldest);
  } finally {
    deleteUsersWithUsername("feeduser");
  }
});

test("listTimeline breaks createdAt ties by id descending", () => {
  const authorId = insertTestUser("feeduser");
  const m1 = insertOwnedMedia(authorId);
  const at = new Date("2027-02-01T00:00:00Z");
  const a = insertDatedPost(authorId, at, [m1]);
  const b = insertDatedPost(authorId, at, [m1]);
  const expected = [a, b].sort((x, y) => (x > y ? -1 : 1));

  try {
    const mine = listTimeline({ limit: 2 }, authorId).items.map(
      item => item.id
    );
    expect(mine).toEqual(expected);
  } finally {
    deleteUsersWithUsername("feeduser");
  }
});

test("listTimeline skips a post whose media are gone and throws for malformed cursors", () => {
  const authorId = insertTestUser("feeduser");
  const m1 = insertOwnedMedia(authorId);
  const m2 = insertOwnedMedia(authorId);
  const base = new Date("2027-01-01T00:00:00Z").getTime();
  const doomed = insertDatedPost(authorId, new Date(base + 1000), [m2]);
  const survivor = insertDatedPost(authorId, new Date(base), [m1]);
  db.delete(media).where(eq(media.id, m2)).run();

  try {
    const page = listTimeline({ limit: 2 }, authorId);
    expect(page.items.map(item => item.id)).toEqual([survivor]);
    expect(page.items.map(item => item.id)).not.toContain(doomed);

    for (const cursor of ["!!!", "not-base64url-json", "e30="]) {
      expect(
        expectAppError(() => listTimeline({ cursor }, authorId)).status
      ).toBe(400);
    }
  } finally {
    deleteUsersWithUsername("feeduser");
  }
});

test("deletePost removes the post row, postMedia links, media rows, and enqueues cleanup", () => {
  const authorId = insertTestUser("postauthor");
  const m1 = insertOwnedMedia(authorId);
  const m2 = insertOwnedMedia(authorId);

  try {
    const post = createPost(authorId, {
      caption: "to be deleted",
      mediaIds: [m1, m2]
    });

    const result = deletePost(authorId, post.id);
    expect(result).toEqual({ postId: post.id });

    // post row is gone
    const postRow = db.select().from(posts).where(eq(posts.id, post.id)).get();
    expect(postRow).toBeUndefined();

    // postMedia links are gone
    const links = db
      .select()
      .from(postMedia)
      .where(eq(postMedia.postId, post.id))
      .all();
    expect(links).toHaveLength(0);

    // media rows are gone
    const mediaRows = db.select().from(media).where(eq(media.id, m1)).all();
    expect(mediaRows).toHaveLength(0);

    // cleanup jobs are queued
    const jobs = db
      .select()
      .from(mediaCleanupJobs)
      .where(eq(mediaCleanupJobs.mediaId, m1))
      .all();
    expect(jobs).toHaveLength(1);
    expect(jobs[0]?.state).toBe("pending");
  } finally {
    deleteUsersWithUsername("postauthor");
  }
});

test("media shared with a second post survives deleting one of the posts", () => {
  const authorId = insertTestUser("postauthor");
  const sharedMedia = insertOwnedMedia(authorId);
  const soloMedia = insertOwnedMedia(authorId);

  try {
    const post1 = createPost(authorId, {
      caption: "post 1",
      mediaIds: [sharedMedia, soloMedia]
    });
    const post2 = createPost(authorId, {
      caption: "post 2",
      mediaIds: [sharedMedia]
    });

    deletePost(authorId, post1.id);

    // post1 is deleted
    expect(
      db.select().from(posts).where(eq(posts.id, post1.id)).get()
    ).toBeUndefined();

    // soloMedia was unreferenced, so it is retired and queued
    expect(
      db.select().from(media).where(eq(media.id, soloMedia)).get()
    ).toBeUndefined();
    expect(
      db
        .select()
        .from(mediaCleanupJobs)
        .where(eq(mediaCleanupJobs.mediaId, soloMedia))
        .get()
    ).toBeDefined();

    // sharedMedia is still referenced by post2, so it stays
    expect(
      db.select().from(media).where(eq(media.id, sharedMedia)).get()
    ).toBeDefined();
    // and no cleanup job for sharedMedia
    expect(
      db
        .select()
        .from(mediaCleanupJobs)
        .where(eq(mediaCleanupJobs.mediaId, sharedMedia))
        .get()
    ).toBeUndefined();

    // post2 still loads fine
    const post2Detail = getPost(post2.id, authorId);
    expect(post2Detail.media.map(m => m.id)).toEqual([sharedMedia]);
  } finally {
    deleteUsersWithUsername("postauthor");
  }
});

test("deletePost returns 403 for another user's post and 404 for an unknown id", () => {
  const authorId = insertTestUser("postauthor");
  const otherId = insertTestUser("postother");
  const m1 = insertOwnedMedia(authorId);

  try {
    const post = createPost(authorId, {
      caption: "not yours",
      mediaIds: [m1]
    });

    const forbiddenError = expectAppError(() => deletePost(otherId, post.id));
    expect(forbiddenError.status).toBe(403);
    expect(forbiddenError.message).toBe("You can only delete your own posts");

    const notFoundError = expectAppError(() =>
      deletePost(authorId, "unknown-post-id")
    );
    expect(notFoundError.status).toBe(404);
  } finally {
    deleteUsersWithUsername("postauthor");
    deleteUsersWithUsername("postother");
  }
});

test("posts embed reaction summaries with counts and viewer flag from two users", () => {
  const authorId = insertTestUser("postauthor");
  const readerId = insertTestUser("postreader");
  const mediaId = insertOwnedMedia(authorId);

  try {
    const post = createPost(authorId, {
      caption: "reactions test",
      mediaIds: [mediaId]
    });
    expect(post.reactions).toEqual([]);

    addReaction(authorId, {
      targetType: "post",
      targetId: post.id,
      emoji: "❤️"
    });
    addReaction(readerId, {
      targetType: "post",
      targetId: post.id,
      emoji: "❤️"
    });
    addReaction(readerId, {
      targetType: "post",
      targetId: post.id,
      emoji: "🔥"
    });

    const detailForAuthor = getPost(post.id, authorId);
    expect(detailForAuthor.reactions).toEqual([
      { emoji: "❤️", count: 2, reactedByViewer: true },
      { emoji: "🔥", count: 1, reactedByViewer: false }
    ]);

    const detailForReader = getPost(post.id, readerId);
    expect(detailForReader.reactions).toEqual([
      { emoji: "❤️", count: 2, reactedByViewer: true },
      { emoji: "🔥", count: 1, reactedByViewer: true }
    ]);

    const timeline = listTimeline({}, authorId);
    const item = timeline.items.find(i => i.id === post.id);
    expect(item?.reactions).toEqual([
      { emoji: "❤️", count: 2, reactedByViewer: true },
      { emoji: "🔥", count: 1, reactedByViewer: false }
    ]);
  } finally {
    deleteUsersWithUsername("postauthor");
    deleteUsersWithUsername("postreader");
  }
});
