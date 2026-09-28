import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";

import { comments } from "@/backend/db/schema";
import { db } from "@/backend/lib/db";
import { AppError } from "@/backend/lib/errors";
import {
  deleteUsersWithUsername,
  insertOwnedMedia,
  insertTestUser
} from "@/backend/tests/helpers";

import {
  addReaction,
  listReactionGroups,
  reactionSummariesForComments,
  reactionSummariesForPosts,
  removeReaction
} from "./service";
import { createComment } from "../comments/service";
import { createPost } from "../posts/service";

const HANDLES = ["rxnuser1", "rxnuser2", "rxnuser3"];

beforeEach(() => {
  for (const handle of HANDLES) deleteUsersWithUsername(handle);
});

afterAll(() => {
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

describe("reactions service", () => {
  test("add and remove reaction roundtrip on posts and comments", () => {
    const u1 = insertTestUser("rxnuser1");
    const mediaId = insertOwnedMedia(u1);
    const post = createPost(u1, { caption: "hello", mediaIds: [mediaId] });
    const comment = createComment(u1, { postId: post.id, body: "nice" });

    // Add reaction to post
    const resPost = addReaction(u1, {
      targetType: "post",
      targetId: post.id,
      emoji: "❤️"
    });
    expect(resPost.targetType).toBe("post");
    expect(resPost.targetId).toBe(post.id);
    expect(resPost.reactions).toEqual([
      { emoji: "❤️", count: 1, reactedByViewer: true }
    ]);

    // Add another emoji to post
    const resPost2 = addReaction(u1, {
      targetType: "post",
      targetId: post.id,
      emoji: "🔥"
    });
    expect(resPost2.reactions).toEqual([
      { emoji: "❤️", count: 1, reactedByViewer: true },
      { emoji: "🔥", count: 1, reactedByViewer: true }
    ]);

    // Remove reaction from post
    const resPostRemove = removeReaction(u1, {
      targetType: "post",
      targetId: post.id,
      emoji: "❤️"
    });
    expect(resPostRemove.reactions).toEqual([
      { emoji: "🔥", count: 1, reactedByViewer: true }
    ]);

    // Add reaction to comment
    const resComment = addReaction(u1, {
      targetType: "comment",
      targetId: comment.id,
      emoji: "👍"
    });
    expect(resComment.targetType).toBe("comment");
    expect(resComment.targetId).toBe(comment.id);
    expect(resComment.reactions).toEqual([
      { emoji: "👍", count: 1, reactedByViewer: true }
    ]);

    // Remove reaction from comment
    const resCommentRemove = removeReaction(u1, {
      targetType: "comment",
      targetId: comment.id,
      emoji: "👍"
    });
    expect(resCommentRemove.reactions).toEqual([]);
  });

  test("duplicate reaction rejects with 409 conflict", () => {
    const u1 = insertTestUser("rxnuser1");
    const mediaId = insertOwnedMedia(u1);
    const post = createPost(u1, { caption: "hello", mediaIds: [mediaId] });

    addReaction(u1, {
      targetType: "post",
      targetId: post.id,
      emoji: "🎉"
    });

    const err = expectAppError(() =>
      addReaction(u1, {
        targetType: "post",
        targetId: post.id,
        emoji: "🎉"
      })
    );
    expect(err.status).toBe(409);
    expect(err.message).toBe("Already reacted");
  });

  test("unknown post and comment reject with 404 not found", () => {
    const u1 = insertTestUser("rxnuser1");

    const errPost = expectAppError(() =>
      addReaction(u1, {
        targetType: "post",
        targetId: "nonexistent-post-id",
        emoji: "❤️"
      })
    );
    expect(errPost.status).toBe(404);

    const errComment = expectAppError(() =>
      addReaction(u1, {
        targetType: "comment",
        targetId: "nonexistent-comment-id",
        emoji: "❤️"
      })
    );
    expect(errComment.status).toBe(404);

    const errRemove = expectAppError(() =>
      removeReaction(u1, {
        targetType: "post",
        targetId: "nonexistent-post-id",
        emoji: "❤️"
      })
    );
    expect(errRemove.status).toBe(404);
    expect(errRemove.message).toBe("Reaction not found");
  });

  test("reacting to tombstoned comment rejects with 409 conflict", () => {
    const u1 = insertTestUser("rxnuser1");
    const mediaId = insertOwnedMedia(u1);
    const post = createPost(u1, { caption: "hello", mediaIds: [mediaId] });
    const comment = createComment(u1, { postId: post.id, body: "nice" });

    // Mark comment as deleted (tombstone)
    db.update(comments)
      .set({ deletedAt: new Date(), body: "" })
      .where(eq(comments.id, comment.id))
      .run();

    const err = expectAppError(() =>
      addReaction(u1, {
        targetType: "comment",
        targetId: comment.id,
        emoji: "😮"
      })
    );
    expect(err.status).toBe(409);
    expect(err.message).toBe("Comment was deleted");
  });

  test("batching summaries correctly reflects viewer flag, counts, and chronological order", async () => {
    const u1 = insertTestUser("rxnuser1");
    const u2 = insertTestUser("rxnuser2");
    const mediaId = insertOwnedMedia(u1);
    const post = createPost(u1, { caption: "hello", mediaIds: [mediaId] });

    // u1 reacts with 😂
    addReaction(u1, { targetType: "post", targetId: post.id, emoji: "😂" });
    // u2 reacts with 😂 (increases count)
    addReaction(u2, { targetType: "post", targetId: post.id, emoji: "😂" });
    // u2 reacts with ❤️ (second emoji)
    addReaction(u2, { targetType: "post", targetId: post.id, emoji: "❤️" });

    const forU1 = reactionSummariesForPosts([post.id], u1).get(post.id) ?? [];
    expect(forU1).toEqual([
      { emoji: "😂", count: 2, reactedByViewer: true },
      { emoji: "❤️", count: 1, reactedByViewer: false }
    ]);

    const forU2 = reactionSummariesForPosts([post.id], u2).get(post.id) ?? [];
    expect(forU2).toEqual([
      { emoji: "😂", count: 2, reactedByViewer: true },
      { emoji: "❤️", count: 1, reactedByViewer: true }
    ]);

    // Check with non-reacting user
    const u3 = insertTestUser("rxnuser3");
    const forU3 = reactionSummariesForPosts([post.id], u3).get(post.id) ?? [];
    expect(forU3).toEqual([
      { emoji: "😂", count: 2, reactedByViewer: false },
      { emoji: "❤️", count: 1, reactedByViewer: false }
    ]);

    // Test reactionSummariesForComments as well
    const comment = createComment(u1, { postId: post.id, body: "comment" });
    addReaction(u1, {
      targetType: "comment",
      targetId: comment.id,
      emoji: "🔥"
    });
    const cSummary =
      reactionSummariesForComments([comment.id], u1).get(comment.id) ?? [];
    expect(cSummary).toEqual([
      { emoji: "🔥", count: 1, reactedByViewer: true }
    ]);
  });

  test("listReactionGroups returns groups ordered by first reaction with users in order", () => {
    const u1 = insertTestUser("rxnuser1");
    const u2 = insertTestUser("rxnuser2");
    const u3 = insertTestUser("rxnuser3");
    const mediaId = insertOwnedMedia(u1);
    const post = createPost(u1, { caption: "hello", mediaIds: [mediaId] });

    // u1 reacts 🎉
    addReaction(u1, { targetType: "post", targetId: post.id, emoji: "🎉" });
    // u2 reacts 🔥
    addReaction(u2, { targetType: "post", targetId: post.id, emoji: "🔥" });
    // u3 reacts 🎉
    addReaction(u3, { targetType: "post", targetId: post.id, emoji: "🎉" });

    const groupsResult = listReactionGroups("post", post.id);
    expect(groupsResult.targetType).toBe("post");
    expect(groupsResult.targetId).toBe(post.id);
    expect(groupsResult.groups).toHaveLength(2);

    // Group 1: 🎉 (first reacted by u1, then u3)
    expect(groupsResult.groups[0]?.emoji).toBe("🎉");
    expect(groupsResult.groups[0]?.count).toBe(2);
    expect(groupsResult.groups[0]?.users.map(u => u.id)).toEqual([u1, u3]);

    // Group 2: 🔥 (first reacted by u2)
    expect(groupsResult.groups[1]?.emoji).toBe("🔥");
    expect(groupsResult.groups[1]?.count).toBe(1);
    expect(groupsResult.groups[1]?.users.map(u => u.id)).toEqual([u2]);
  });
});
