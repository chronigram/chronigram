import { afterAll, expect, test } from "bun:test";
import { eq } from "drizzle-orm";

import { comments, user } from "@/backend/db/schema";
import { db } from "@/backend/lib/db";
import { AppError } from "@/backend/lib/errors";
import {
  deleteUsersWithUsername,
  insertOwnedMedia,
  insertTestUser
} from "@/backend/tests/helpers";

import { createComment, deleteComment, listComments } from "./service";
import { createPost } from "../posts/service";

const HANDLES = [
  "commentauthor",
  "commentreader",
  "commentadmin",
  "commentother"
];

afterAll(() => {
  // User deletes cascade posts and comments.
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

function insertDatedComment(
  postId: string,
  authorId: string,
  createdAt: Date,
  parentId?: string
): string {
  const id = crypto.randomUUID();
  db.insert(comments)
    .values({ id, postId, authorId, body: "seeded", createdAt, parentId })
    .run();
  return id;
}

test("createComment stores the body with the resolved author", () => {
  const authorId = insertTestUser("commentauthor");
  const mediaId = insertOwnedMedia(authorId);
  const post = createPost(authorId, { caption: "", mediaIds: [mediaId] });

  try {
    const view = createComment(authorId, {
      postId: post.id,
      body: "nice shot!"
    });
    expect(view.body).toBe("nice shot!");
    expect(view.author).toMatchObject({
      id: authorId,
      username: "commentauthor",
      avatar: null
    });
    expect(view.parentId).toBeNull();
    expect(view.replyToId).toBeNull();
    expect(view.deletedAt).toBeNull();
    expect(view.replyCount).toBe(0);
    expect(view.replies).toEqual([]);
    expect(typeof view.createdAt).toBe("string");
  } finally {
    deleteUsersWithUsername("commentauthor");
  }
});

test("createComment rejects an unknown post", () => {
  const authorId = insertTestUser("commentauthor");

  try {
    const thrown = expectAppError(() =>
      createComment(authorId, { postId: "no-such-post", body: "hi" })
    );
    expect(thrown.status).toBe(404);
  } finally {
    deleteUsersWithUsername("commentauthor");
  }
});

test("createComment anchors reply to root and normalizes reply-to-reply", () => {
  const authorId = insertTestUser("commentauthor");
  const readerId = insertTestUser("commentreader");
  const mediaId = insertOwnedMedia(authorId);
  const post = createPost(authorId, { caption: "", mediaIds: [mediaId] });

  try {
    const root = createComment(authorId, {
      postId: post.id,
      body: "root comment"
    });
    expect(root.parentId).toBeNull();
    expect(root.replyToId).toBeNull();

    // Direct reply to root: parentId is root.id, replyToId is null
    const reply1 = createComment(readerId, {
      postId: post.id,
      parentId: root.id,
      body: "first reply"
    });
    expect(reply1.parentId).toBe(root.id);
    expect(reply1.replyToId).toBeNull();

    // Reply to reply: parentId normalized to root.id, replyToId is reply1.id
    const reply2 = createComment(authorId, {
      postId: post.id,
      parentId: reply1.id,
      body: "replying to reply1"
    });
    expect(reply2.parentId).toBe(root.id);
    expect(reply2.replyToId).toBe(reply1.id);
  } finally {
    deleteUsersWithUsername("commentauthor");
    deleteUsersWithUsername("commentreader");
  }
});

test("createComment rejects cross-post parent (400), unknown parent (404), and tombstone parent (409)", () => {
  const authorId = insertTestUser("commentauthor");
  const mediaId1 = insertOwnedMedia(authorId);
  const mediaId2 = insertOwnedMedia(authorId);
  const post1 = createPost(authorId, { caption: "", mediaIds: [mediaId1] });
  const post2 = createPost(authorId, { caption: "", mediaIds: [mediaId2] });

  try {
    const rootPost1 = createComment(authorId, {
      postId: post1.id,
      body: "root 1"
    });

    // Unknown parent: 404
    expect(
      expectAppError(() =>
        createComment(authorId, {
          postId: post1.id,
          parentId: "non-existent-parent",
          body: "reply"
        })
      ).status
    ).toBe(404);

    // Cross-post parent: 400
    expect(
      expectAppError(() =>
        createComment(authorId, {
          postId: post2.id,
          parentId: rootPost1.id,
          body: "reply cross-post"
        })
      ).status
    ).toBe(400);

    // Reply to root, then delete root -> becomes tombstone
    createComment(authorId, {
      postId: post1.id,
      parentId: rootPost1.id,
      body: "reply to make root tombstoneable"
    });
    deleteComment({ id: authorId, isAdmin: false }, rootPost1.id);

    // Replying to tombstoned root: 409
    expect(
      expectAppError(() =>
        createComment(authorId, {
          postId: post1.id,
          parentId: rootPost1.id,
          body: "replying to tombstone"
        })
      ).status
    ).toBe(409);
  } finally {
    deleteUsersWithUsername("commentauthor");
  }
});

test("listComments pages newest-first with totals, authors, and replies", () => {
  const authorId = insertTestUser("commentauthor");
  const readerId = insertTestUser("commentreader");
  const mediaId = insertOwnedMedia(authorId);
  const post = createPost(authorId, { caption: "", mediaIds: [mediaId] });
  const base = new Date("2026-01-01T00:00:00Z").getTime();

  const rootOld = insertDatedComment(post.id, authorId, new Date(base));
  const replyOld1 = insertDatedComment(
    post.id,
    readerId,
    new Date(base + 1000),
    rootOld
  );
  const replyOld2 = insertDatedComment(
    post.id,
    authorId,
    new Date(base + 2000),
    rootOld
  );

  const rootNew = insertDatedComment(post.id, readerId, new Date(base + 10000));
  const replyNew1 = insertDatedComment(
    post.id,
    readerId,
    new Date(base + 11000),
    rootNew
  );

  try {
    const list = listComments(post.id);
    expect(list.total).toBe(2); // Roots only
    expect(list.items.map(item => item.id)).toEqual([rootNew, rootOld]);

    // Check replies on rootNew
    const itemNew = list.items[0]!;
    expect(itemNew.replyCount).toBe(1);
    expect(itemNew.replies.map(r => r.id)).toEqual([replyNew1]);
    expect(itemNew.replies[0]!.author.id).toBe(readerId);

    // Check replies on rootOld (newest-first)
    const itemOld = list.items[1]!;
    expect(itemOld.replyCount).toBe(2);
    expect(itemOld.replies.map(r => r.id)).toEqual([replyOld2, replyOld1]);
    expect(itemOld.replies[0]!.author.id).toBe(authorId);
    expect(itemOld.replies[1]!.author.id).toBe(readerId);
  } finally {
    deleteUsersWithUsername("commentauthor");
    deleteUsersWithUsername("commentreader");
  }
});

test("listComments cursors page roots, never stranding replies", () => {
  const authorId = insertTestUser("commentauthor");
  const readerId = insertTestUser("commentreader");
  const mediaId = insertOwnedMedia(authorId);
  const post = createPost(authorId, { caption: "", mediaIds: [mediaId] });
  const base = new Date("2026-01-01T00:00:00Z").getTime();

  const oldestRoot = insertDatedComment(post.id, readerId, new Date(base));
  const replyOldest = insertDatedComment(
    post.id,
    authorId,
    new Date(base + 100),
    oldestRoot
  );
  const middleRoot = insertDatedComment(
    post.id,
    authorId,
    new Date(base + 1000)
  );
  const newestRoot = insertDatedComment(
    post.id,
    readerId,
    new Date(base + 2000)
  );

  try {
    const firstPage = listComments(post.id, { limit: 2 });
    expect(firstPage.total).toBe(3);
    expect(firstPage.items.map(item => item.id)).toEqual([
      newestRoot,
      middleRoot
    ]);

    const secondPage = listComments(post.id, {
      limit: 2,
      cursor: firstPage.nextCursor
    });
    expect(secondPage.items.map(item => item.id)).toEqual([oldestRoot]);
    expect(secondPage.items[0]!.replies.map(r => r.id)).toEqual([replyOldest]);
    expect(secondPage.total).toBe(3);
    expect(secondPage.nextCursor).toBeUndefined();
  } finally {
    deleteUsersWithUsername("commentauthor");
    deleteUsersWithUsername("commentreader");
  }
});

test("listComments lists tombstoned root with deletedAt and replies intact", () => {
  const authorId = insertTestUser("commentauthor");
  const mediaId = insertOwnedMedia(authorId);
  const post = createPost(authorId, { caption: "", mediaIds: [mediaId] });

  try {
    const root = createComment(authorId, {
      postId: post.id,
      body: "initial root"
    });
    const reply = createComment(authorId, {
      postId: post.id,
      parentId: root.id,
      body: "a reply"
    });

    // Delete root -> becomes tombstone
    deleteComment({ id: authorId, isAdmin: false }, root.id);

    const list = listComments(post.id);
    expect(list.total).toBe(1);
    expect(list.items[0]!.id).toBe(root.id);
    expect(list.items[0]!.body).toBe("");
    expect(list.items[0]!.deletedAt).not.toBeNull();
    expect(list.items[0]!.replyCount).toBe(1);
    expect(list.items[0]!.replies[0]!.id).toBe(reply.id);
    expect(list.items[0]!.replies[0]!.body).toBe("a reply");
  } finally {
    deleteUsersWithUsername("commentauthor");
  }
});

test("deleteComment authorization and deletion behaviors", () => {
  const authorId = insertTestUser("commentauthor");
  const otherId = insertTestUser("commentother");
  const adminId = insertTestUser("commentadmin");
  db.update(user).set({ role: "admin" }).where(eq(user.id, adminId)).run();

  const mediaId = insertOwnedMedia(authorId);
  const post = createPost(authorId, { caption: "", mediaIds: [mediaId] });

  try {
    // 1. Author deletes childless root -> hard delete
    const root1 = createComment(authorId, {
      postId: post.id,
      body: "childless root"
    });
    deleteComment({ id: authorId, isAdmin: false }, root1.id);
    const row1 = db
      .select()
      .from(comments)
      .where(eq(comments.id, root1.id))
      .get();
    expect(row1).toBeUndefined();

    // 2. Author deletes reply -> hard delete
    const root2 = createComment(authorId, {
      postId: post.id,
      body: "root with reply"
    });
    const reply1 = createComment(authorId, {
      postId: post.id,
      parentId: root2.id,
      body: "reply to root 2"
    });
    deleteComment({ id: authorId, isAdmin: false }, reply1.id);
    const replyRow = db
      .select()
      .from(comments)
      .where(eq(comments.id, reply1.id))
      .get();
    expect(replyRow).toBeUndefined();

    // 3. Author deletes root with replies -> tombstone
    const reply2 = createComment(authorId, {
      postId: post.id,
      parentId: root2.id,
      body: "another reply"
    });
    deleteComment({ id: authorId, isAdmin: false }, root2.id);
    const tombstoneRow = db
      .select()
      .from(comments)
      .where(eq(comments.id, root2.id))
      .get();
    expect(tombstoneRow).toBeDefined();
    expect(tombstoneRow!.body).toBe("");
    expect(tombstoneRow!.deletedAt).not.toBeNull();

    // Re-deleting tombstone is idempotent
    expect(deleteComment({ id: authorId, isAdmin: false }, root2.id)).toEqual({
      commentId: root2.id
    });

    // 4. Non-author, non-admin cannot delete -> 403
    expect(
      expectAppError(() =>
        deleteComment({ id: otherId, isAdmin: false }, reply2.id)
      ).status
    ).toBe(403);

    // 5. Admin can delete another user's comment -> ok
    expect(deleteComment({ id: adminId, isAdmin: true }, reply2.id)).toEqual({
      commentId: reply2.id
    });
  } finally {
    deleteUsersWithUsername("commentauthor");
    deleteUsersWithUsername("commentother");
    deleteUsersWithUsername("commentadmin");
  }
});

test("tombstone GC: deleting last reply under tombstoned root removes root too", () => {
  const authorId = insertTestUser("commentauthor");
  const mediaId = insertOwnedMedia(authorId);
  const post = createPost(authorId, { caption: "", mediaIds: [mediaId] });

  try {
    const root = createComment(authorId, { postId: post.id, body: "root" });
    const reply1 = createComment(authorId, {
      postId: post.id,
      parentId: root.id,
      body: "reply 1"
    });
    const reply2 = createComment(authorId, {
      postId: post.id,
      parentId: root.id,
      body: "reply 2"
    });

    // Tombstone the root
    deleteComment({ id: authorId, isAdmin: false }, root.id);
    expect(
      db.select().from(comments).where(eq(comments.id, root.id)).get()
        ?.deletedAt
    ).not.toBeNull();

    // Delete reply 1: root still has reply 2, so root remains
    deleteComment({ id: authorId, isAdmin: false }, reply1.id);
    expect(
      db.select().from(comments).where(eq(comments.id, root.id)).get()
    ).toBeDefined();

    // Delete reply 2 (the last reply): tombstone GC reaps the root
    deleteComment({ id: authorId, isAdmin: false }, reply2.id);
    expect(
      db.select().from(comments).where(eq(comments.id, root.id)).get()
    ).toBeUndefined();

    // After GC, deleting that root is a 404
    expect(
      expectAppError(() =>
        deleteComment({ id: authorId, isAdmin: false }, root.id)
      ).status
    ).toBe(404);
  } finally {
    deleteUsersWithUsername("commentauthor");
  }
});

test("tombstone GC: deleting last reply under live root leaves root intact", () => {
  const authorId = insertTestUser("commentauthor");
  const mediaId = insertOwnedMedia(authorId);
  const post = createPost(authorId, { caption: "", mediaIds: [mediaId] });

  try {
    const root = createComment(authorId, {
      postId: post.id,
      body: "live root"
    });
    const reply = createComment(authorId, {
      postId: post.id,
      parentId: root.id,
      body: "reply to live root"
    });

    // Delete the only reply: root is NOT a tombstone (deletedAt is null), so it remains
    deleteComment({ id: authorId, isAdmin: false }, reply.id);
    const rootRow = db
      .select()
      .from(comments)
      .where(eq(comments.id, root.id))
      .get();
    expect(rootRow).toBeDefined();
    expect(rootRow!.body).toBe("live root");
    expect(rootRow!.deletedAt).toBeNull();
  } finally {
    deleteUsersWithUsername("commentauthor");
  }
});

test("tombstone GC: fresh reply keeps tombstoned thread alive", () => {
  const authorId = insertTestUser("commentauthor");
  const readerId = insertTestUser("commentreader");
  const mediaId = insertOwnedMedia(authorId);
  const post = createPost(authorId, { caption: "", mediaIds: [mediaId] });

  try {
    const root = createComment(authorId, { postId: post.id, body: "root" });
    const reply1 = createComment(authorId, {
      postId: post.id,
      parentId: root.id,
      body: "reply 1"
    });

    // Tombstone the root
    deleteComment({ id: authorId, isAdmin: false }, root.id);

    // New reply added to the thread by replying to reply1
    // (normalizes parentId to root.id)
    const reply2 = createComment(readerId, {
      postId: post.id,
      parentId: reply1.id,
      body: "reply 2"
    });
    expect(reply2.parentId).toBe(root.id);

    // Delete reply 1: root stays because reply 2 exists
    deleteComment({ id: authorId, isAdmin: false }, reply1.id);
    expect(
      db.select().from(comments).where(eq(comments.id, root.id)).get()
    ).toBeDefined();

    // Delete reply 2: root reaped
    deleteComment({ id: readerId, isAdmin: false }, reply2.id);
    expect(
      db.select().from(comments).where(eq(comments.id, root.id)).get()
    ).toBeUndefined();
  } finally {
    deleteUsersWithUsername("commentauthor");
    deleteUsersWithUsername("commentreader");
  }
});
