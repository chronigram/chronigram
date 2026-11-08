import { afterAll, expect, test } from "bun:test";
import { eq } from "drizzle-orm";

import { comments, media, mediaCleanupJobs, user } from "@/backend/db/schema";
import { db } from "@/backend/lib/db";
import { AppError } from "@/backend/lib/errors";
import { retireUnreferencedMedia } from "@/backend/modules/media/cleanup";
import { addReaction } from "@/backend/modules/reactions/service";
import {
  deleteUsersWithUsername,
  insertOwnedMedia,
  insertTestUser
} from "@/backend/tests/helpers";

import {
  createComment,
  deleteComment,
  listComments,
  listReplies
} from "./service";
import { createPost, deletePost } from "../posts/service";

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
    expect(view.reactions).toEqual([]);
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
  insertDatedComment(post.id, readerId, new Date(base + 1000), rootOld);
  insertDatedComment(post.id, authorId, new Date(base + 2000), rootOld);

  const rootNew = insertDatedComment(post.id, readerId, new Date(base + 10000));
  insertDatedComment(post.id, readerId, new Date(base + 11000), rootNew);

  try {
    const list = listComments(post.id, {}, authorId);
    expect(list.total).toBe(2); // Roots only
    expect(list.items.map(item => item.id)).toEqual([rootNew, rootOld]);

    // Check replyCount on rootNew
    const itemNew = list.items[0]!;
    expect(itemNew.replyCount).toBe(1);

    // Check replyCount on rootOld
    const itemOld = list.items[1]!;
    expect(itemOld.replyCount).toBe(2);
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
  insertDatedComment(post.id, authorId, new Date(base + 100), oldestRoot);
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
    const firstPage = listComments(post.id, { limit: 2 }, authorId);
    expect(firstPage.total).toBe(3);
    expect(firstPage.items.map(item => item.id)).toEqual([
      newestRoot,
      middleRoot
    ]);

    const secondPage = listComments(
      post.id,
      {
        limit: 2,
        cursor: firstPage.nextCursor
      },
      authorId
    );
    expect(secondPage.items.map(item => item.id)).toEqual([oldestRoot]);
    expect(secondPage.total).toBe(3);
    expect(secondPage.nextCursor).toBeUndefined();
  } finally {
    deleteUsersWithUsername("commentauthor");
    deleteUsersWithUsername("commentreader");
  }
});

test("listComments order=asc pages oldest-first with forward cursor chaining", () => {
  const authorId = insertTestUser("commentauthor");
  const readerId = insertTestUser("commentreader");
  const mediaId = insertOwnedMedia(authorId);
  const post = createPost(authorId, { caption: "", mediaIds: [mediaId] });
  const base = new Date("2026-01-01T00:00:00Z").getTime();

  const oldestRoot = insertDatedComment(post.id, readerId, new Date(base));
  insertDatedComment(post.id, authorId, new Date(base + 1000), oldestRoot);
  const middleRoot = insertDatedComment(
    post.id,
    authorId,
    new Date(base + 2000)
  );
  const newestRoot = insertDatedComment(
    post.id,
    readerId,
    new Date(base + 3000)
  );

  try {
    const firstPage = listComments(
      post.id,
      { limit: 2, order: "asc" },
      authorId
    );
    expect(firstPage.total).toBe(3);
    expect(firstPage.items.map(item => item.id)).toEqual([
      oldestRoot,
      middleRoot
    ]);

    const secondPage = listComments(
      post.id,
      {
        limit: 2,
        order: "asc",
        cursor: firstPage.nextCursor
      },
      authorId
    );
    expect(secondPage.items.map(item => item.id)).toEqual([newestRoot]);
    expect(secondPage.total).toBe(3);
    expect(secondPage.nextCursor).toBeUndefined();
  } finally {
    deleteUsersWithUsername("commentauthor");
    deleteUsersWithUsername("commentreader");
  }
});

test("listComments asc and desc walk the same roots in mirror order across a same-second tie", () => {
  const authorId = insertTestUser("commentauthor");
  const mediaId = insertOwnedMedia(authorId);
  const post = createPost(authorId, { caption: "", mediaIds: [mediaId] });
  const base = new Date("2026-01-01T00:00:00Z").getTime();

  insertDatedComment(post.id, authorId, new Date(base));
  insertDatedComment(post.id, authorId, new Date(base + 10000));
  insertDatedComment(post.id, authorId, new Date(base + 10000));
  insertDatedComment(post.id, authorId, new Date(base + 10000));
  insertDatedComment(post.id, authorId, new Date(base + 20000));

  try {
    const walkRoots = (order: "asc" | "desc") => {
      const ids: string[] = [];
      let cursor: string | undefined;
      let pages = 0;
      do {
        const page = listComments(
          post.id,
          { limit: 2, order, cursor },
          authorId
        );
        ids.push(...page.items.map(item => item.id));
        cursor = page.nextCursor;
        pages += 1;
      } while (cursor && pages < 50);

      expect(cursor).toBeUndefined();
      return ids;
    };

    const ascIds = walkRoots("asc");
    const descIds = walkRoots("desc");

    expect(ascIds).toHaveLength(5);
    expect(new Set(ascIds).size).toBe(5);
    expect(descIds).toHaveLength(5);
    expect(new Set(descIds).size).toBe(5);
    expect(ascIds).toEqual([...descIds].reverse());
  } finally {
    deleteUsersWithUsername("commentauthor");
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
    createComment(authorId, {
      postId: post.id,
      parentId: root.id,
      body: "a reply"
    });

    // Delete root -> becomes tombstone
    deleteComment({ id: authorId, isAdmin: false }, root.id);

    const list = listComments(post.id, {}, authorId);
    expect(list.total).toBe(1);
    expect(list.items[0]!.id).toBe(root.id);
    expect(list.items[0]!.body).toBe("");
    expect(list.items[0]!.deletedAt).not.toBeNull();
    expect(list.items[0]!.replyCount).toBe(1);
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

test("listReplies pages a thread oldest->newest with total, authors, and forward cursor chaining", () => {
  const authorId = insertTestUser("commentauthor");
  const readerId = insertTestUser("commentreader");
  const mediaId = insertOwnedMedia(authorId);
  const post = createPost(authorId, { caption: "", mediaIds: [mediaId] });
  const base = new Date("2026-01-01T00:00:00Z").getTime();

  const root = insertDatedComment(post.id, authorId, new Date(base));
  const replyIds: string[] = [];
  for (let i = 1; i <= 5; i++) {
    const user = i % 2 === 0 ? readerId : authorId;
    replyIds.push(
      insertDatedComment(post.id, user, new Date(base + i * 1000), root)
    );
  }

  try {
    // Page 1: limit 2
    const page1 = listReplies(root, { limit: 2 }, authorId);
    expect(page1.total).toBe(5);
    expect(page1.items.map(r => r.id)).toEqual(replyIds.slice(0, 2));
    expect(page1.items[0]!.author.id).toBe(authorId);
    expect(page1.items[1]!.author.id).toBe(readerId);
    expect(page1.nextCursor).toBeDefined();

    // Page 2: limit 2
    const page2 = listReplies(
      root,
      { limit: 2, cursor: page1.nextCursor },
      authorId
    );
    expect(page2.total).toBe(5);
    expect(page2.items.map(r => r.id)).toEqual(replyIds.slice(2, 4));
    expect(page2.nextCursor).toBeDefined();

    // Page 3: limit 2
    const page3 = listReplies(
      root,
      { limit: 2, cursor: page2.nextCursor },
      authorId
    );
    expect(page3.total).toBe(5);
    expect(page3.items.map(r => r.id)).toEqual(replyIds.slice(4, 5));
    expect(page3.nextCursor).toBeUndefined();

    // All collected items match replyIds with no overlap/stranded replies
    const collected = [
      ...page1.items.map(r => r.id),
      ...page2.items.map(r => r.id),
      ...page3.items.map(r => r.id)
    ];
    expect(collected).toEqual(replyIds);
  } finally {
    deleteUsersWithUsername("commentauthor");
    deleteUsersWithUsername("commentreader");
  }
});

test("listReplies: unknown parent -> 404; reply id as parent -> 400; replies listable under a tombstoned root", () => {
  const authorId = insertTestUser("commentauthor");
  const mediaId = insertOwnedMedia(authorId);
  const post = createPost(authorId, { caption: "", mediaIds: [mediaId] });

  try {
    // Unknown parent: 404
    expect(
      expectAppError(() => listReplies("unknown-parent-id", {}, authorId))
        .status
    ).toBe(404);

    const root = createComment(authorId, { postId: post.id, body: "root" });
    const reply = createComment(authorId, {
      postId: post.id,
      parentId: root.id,
      body: "reply"
    });

    // Reply id as parent: 400
    expect(
      expectAppError(() => listReplies(reply.id, {}, authorId)).status
    ).toBe(400);

    // Tombstone root
    deleteComment({ id: authorId, isAdmin: false }, root.id);

    // Replies listable under tombstoned root
    const list = listReplies(root.id, {}, authorId);
    expect(list.total).toBe(1);
    expect(list.items).toHaveLength(1);
    expect(list.items[0]!.id).toBe(reply.id);
    expect(list.items[0]!.body).toBe("reply");
  } finally {
    deleteUsersWithUsername("commentauthor");
  }
});

test("comments and replies embed reaction summaries with counts and viewer flag from two users", () => {
  const authorId = insertTestUser("commentauthor");
  const readerId = insertTestUser("commentreader");
  const mediaId = insertOwnedMedia(authorId);
  const post = createPost(authorId, { caption: "", mediaIds: [mediaId] });

  try {
    const root = createComment(authorId, {
      postId: post.id,
      body: "root comment"
    });
    const reply = createComment(authorId, {
      postId: post.id,
      parentId: root.id,
      body: "reply comment"
    });
    expect(root.reactions).toEqual([]);
    expect(reply.reactions).toEqual([]);

    addReaction(authorId, {
      targetType: "comment",
      targetId: root.id,
      emoji: "❤️"
    });
    addReaction(readerId, {
      targetType: "comment",
      targetId: root.id,
      emoji: "❤️"
    });
    addReaction(readerId, {
      targetType: "comment",
      targetId: root.id,
      emoji: "😂"
    });

    addReaction(authorId, {
      targetType: "comment",
      targetId: reply.id,
      emoji: "👍"
    });

    const commentsForAuthor = listComments(post.id, {}, authorId);
    expect(commentsForAuthor.items[0]?.reactions).toEqual([
      { emoji: "❤️", count: 2, reactedByViewer: true },
      { emoji: "😂", count: 1, reactedByViewer: false }
    ]);

    const commentsForReader = listComments(post.id, {}, readerId);
    expect(commentsForReader.items[0]?.reactions).toEqual([
      { emoji: "❤️", count: 2, reactedByViewer: true },
      { emoji: "😂", count: 1, reactedByViewer: true }
    ]);

    const repliesForAuthor = listReplies(root.id, {}, authorId);
    expect(repliesForAuthor.items[0]?.reactions).toEqual([
      { emoji: "👍", count: 1, reactedByViewer: true }
    ]);

    const repliesForReader = listReplies(root.id, {}, readerId);
    expect(repliesForReader.items[0]?.reactions).toEqual([
      { emoji: "👍", count: 1, reactedByViewer: false }
    ]);
  } finally {
    deleteUsersWithUsername("commentauthor");
    deleteUsersWithUsername("commentreader");
  }
});

test("createComment attaches media for root and reply, supports image-only replies, and embeds media in listings", () => {
  const authorId = insertTestUser("commentauthor");
  const readerId = insertTestUser("commentreader");
  const postMediaId = insertOwnedMedia(authorId);
  const post = createPost(authorId, {
    caption: "post",
    mediaIds: [postMediaId]
  });

  const rootMediaId = insertOwnedMedia(authorId);
  const replyMediaId = insertOwnedMedia(readerId);

  try {
    const root = createComment(authorId, {
      postId: post.id,
      body: "root comment with photo",
      mediaId: rootMediaId
    });
    expect(root.media).not.toBeNull();
    expect(root.media?.id).toBe(rootMediaId);
    expect(root.body).toBe("root comment with photo");

    // Image-only reply
    const reply = createComment(readerId, {
      postId: post.id,
      parentId: root.id,
      mediaId: replyMediaId
    });
    expect(reply.media).not.toBeNull();
    expect(reply.media?.id).toBe(replyMediaId);
    expect(reply.body).toBe("");

    const commentsPage = listComments(post.id, {}, authorId);
    expect(commentsPage.items[0]?.media?.id).toBe(rootMediaId);

    const repliesPage = listReplies(root.id, {}, authorId);
    expect(repliesPage.items[0]?.media?.id).toBe(replyMediaId);
  } finally {
    deleteUsersWithUsername("commentauthor");
    deleteUsersWithUsername("commentreader");
  }
});

test("createComment rejects unowned mediaId with a 400 violation", () => {
  const authorId = insertTestUser("commentauthor");
  const readerId = insertTestUser("commentreader");
  const postMediaId = insertOwnedMedia(authorId);
  const post = createPost(authorId, { caption: "", mediaIds: [postMediaId] });
  const authorMediaId = insertOwnedMedia(authorId);

  try {
    const error = expectAppError(() =>
      createComment(readerId, {
        postId: post.id,
        body: "stealing media",
        mediaId: authorMediaId
      })
    );
    expect(error.status).toBe(400);
    expect(error.body.violations).toEqual([
      { field: "mediaId", message: "Image must be uploaded by you" }
    ]);
  } finally {
    deleteUsersWithUsername("commentauthor");
    deleteUsersWithUsername("commentreader");
  }
});

test("deleteComment retires media on hard delete, while tombstone retains media until GC", () => {
  const authorId = insertTestUser("commentauthor");
  const readerId = insertTestUser("commentreader");
  const postMediaId = insertOwnedMedia(authorId);
  const post = createPost(authorId, { caption: "", mediaIds: [postMediaId] });

  const rootMediaId = insertOwnedMedia(authorId);
  const replyMediaId = insertOwnedMedia(readerId);

  try {
    const root = createComment(authorId, {
      postId: post.id,
      body: "root comment",
      mediaId: rootMediaId
    });
    const reply = createComment(readerId, {
      postId: post.id,
      parentId: root.id,
      body: "reply comment",
      mediaId: replyMediaId
    });

    // Tombstone the root (it has a reply)
    deleteComment({ id: authorId, isAdmin: false }, root.id);

    // Root media should still exist because root was tombstoned, not hard-deleted
    const rootMediaStillExists = db
      .select({ id: media.id })
      .from(media)
      .where(eq(media.id, rootMediaId))
      .get();
    expect(rootMediaStillExists).not.toBeNull();

    // Now delete the reply: this hard-deletes the reply (retiring replyMediaId)
    // AND GC-deletes the tombstoned root (retiring rootMediaId)
    deleteComment({ id: readerId, isAdmin: false }, reply.id);

    // Both media rows should now be deleted from media table
    const replyMediaRow = db
      .select({ id: media.id })
      .from(media)
      .where(eq(media.id, replyMediaId))
      .get();
    expect(replyMediaRow).toBeUndefined();

    const rootMediaRow = db
      .select({ id: media.id })
      .from(media)
      .where(eq(media.id, rootMediaId))
      .get();
    expect(rootMediaRow).toBeUndefined();

    // And cleanup jobs should exist for both
    const replyJob = db
      .select({ id: mediaCleanupJobs.id })
      .from(mediaCleanupJobs)
      .where(eq(mediaCleanupJobs.mediaId, replyMediaId))
      .get();
    expect(replyJob).not.toBeUndefined();

    const rootJob = db
      .select({ id: mediaCleanupJobs.id })
      .from(mediaCleanupJobs)
      .where(eq(mediaCleanupJobs.mediaId, rootMediaId))
      .get();
    expect(rootJob).not.toBeUndefined();
  } finally {
    deleteUsersWithUsername("commentauthor");
    deleteUsersWithUsername("commentreader");
  }
});

test("deletePost cascades and retires comment media", () => {
  const authorId = insertTestUser("commentauthor");
  const readerId = insertTestUser("commentreader");
  const postMediaId = insertOwnedMedia(authorId);
  const post = createPost(authorId, { caption: "", mediaIds: [postMediaId] });

  const commentMediaId = insertOwnedMedia(readerId);
  createComment(readerId, {
    postId: post.id,
    body: "comment on post",
    mediaId: commentMediaId
  });

  try {
    deletePost(authorId, post.id);

    // Comment media should be deleted from media table
    const commentMediaRow = db
      .select({ id: media.id })
      .from(media)
      .where(eq(media.id, commentMediaId))
      .get();
    expect(commentMediaRow).toBeUndefined();

    // Cleanup job should be enqueued
    const job = db
      .select({ id: mediaCleanupJobs.id })
      .from(mediaCleanupJobs)
      .where(eq(mediaCleanupJobs.mediaId, commentMediaId))
      .get();
    expect(job).not.toBeUndefined();
  } finally {
    deleteUsersWithUsername("commentauthor");
    deleteUsersWithUsername("commentreader");
  }
});

test("retireUnreferencedMedia retains media when referenced by a comment", () => {
  const authorId = insertTestUser("commentauthor");
  const postMediaId = insertOwnedMedia(authorId);
  const post = createPost(authorId, { caption: "", mediaIds: [postMediaId] });
  const commentMediaId = insertOwnedMedia(authorId);

  createComment(authorId, {
    postId: post.id,
    body: "has media",
    mediaId: commentMediaId
  });

  try {
    const retired = db.transaction(tx =>
      retireUnreferencedMedia(tx, commentMediaId)
    );
    expect(retired).toBeNull();

    const stillExists = db
      .select({ id: media.id })
      .from(media)
      .where(eq(media.id, commentMediaId))
      .get();
    expect(stillExists).not.toBeNull();
  } finally {
    deleteUsersWithUsername("commentauthor");
  }
});
