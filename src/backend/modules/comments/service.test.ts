import { afterAll, expect, test } from "bun:test";

import { comments } from "@/backend/db/schema";
import { db } from "@/backend/lib/db";
import { AppError } from "@/backend/lib/errors";
import {
  deleteUsersWithUsername,
  insertOwnedMedia,
  insertTestUser
} from "@/backend/tests/helpers";

import { createComment, listComments } from "./service";
import { createPost } from "../posts/service";

const HANDLES = ["commentauthor", "commentreader"];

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

function insertDatedComment(
  postId: string,
  authorId: string,
  createdAt: Date
): string {
  const id = crypto.randomUUID();
  db.insert(comments)
    .values({ id, postId, authorId, body: "seeded", createdAt })
    .run();
  return id;
}

test("listComments pages newest-first with totals and authors", () => {
  const authorId = insertTestUser("commentauthor");
  const readerId = insertTestUser("commentreader");
  const mediaId = insertOwnedMedia(authorId);
  const post = createPost(authorId, { caption: "", mediaIds: [mediaId] });
  const base = new Date("2026-01-01T00:00:00Z").getTime();
  const oldest = insertDatedComment(post.id, readerId, new Date(base));
  const middle = insertDatedComment(post.id, authorId, new Date(base + 1000));
  const newest = insertDatedComment(post.id, readerId, new Date(base + 2000));

  try {
    const firstPage = listComments(post.id, { limit: 2 });
    expect(firstPage.total).toBe(3);
    expect(firstPage.items.map(item => item.id)).toEqual([newest, middle]);
    expect(firstPage.items[0]).toMatchObject({ author: { id: readerId } });
    expect(firstPage.items[1]).toMatchObject({ author: { id: authorId } });

    const secondPage = listComments(post.id, {
      limit: 2,
      cursor: firstPage.nextCursor
    });
    expect(secondPage.items.map(item => item.id)).toEqual([oldest]);
    expect(secondPage.total).toBe(3);
    expect(secondPage.nextCursor).toBeUndefined();
  } finally {
    deleteUsersWithUsername("commentauthor");
    deleteUsersWithUsername("commentreader");
  }
});

test("listComments breaks createdAt ties by id descending", () => {
  const authorId = insertTestUser("commentauthor");
  const mediaId = insertOwnedMedia(authorId);
  const post = createPost(authorId, { caption: "", mediaIds: [mediaId] });
  const at = new Date("2026-02-01T00:00:00Z");
  const a = insertDatedComment(post.id, authorId, at);
  const b = insertDatedComment(post.id, authorId, at);
  const expected = [a, b].sort((x, y) => (x > y ? -1 : 1));

  try {
    const page = listComments(post.id);
    expect(page.items.map(item => item.id)).toEqual(expected);
  } finally {
    deleteUsersWithUsername("commentauthor");
  }
});

test("listComments throws for unknown posts and malformed cursors", () => {
  const authorId = insertTestUser("commentauthor");
  const mediaId = insertOwnedMedia(authorId);
  const post = createPost(authorId, { caption: "", mediaIds: [mediaId] });
  insertDatedComment(post.id, authorId, new Date());

  try {
    expect(expectAppError(() => listComments("no-such-post")).status).toBe(404);
    for (const cursor of ["!!!", "not-base64url-json", "e30="]) {
      expect(
        expectAppError(() => listComments(post.id, { cursor })).status
      ).toBe(400);
    }
  } finally {
    deleteUsersWithUsername("commentauthor");
  }
});
