import { and, asc, count, eq, inArray, min, sql } from "drizzle-orm";

import { comments, posts, reactions } from "@/backend/db/schema";
import { db } from "@/backend/lib/db";
import { conflict, notFound } from "@/backend/lib/errors";
import type { UserSummary } from "@/backend/modules/users/model";
import { getUserSummaries } from "@/backend/modules/users/service";
import type { ReactionEmoji } from "@/shared/reactions";

import type {
  CreateReactionBody,
  ReactionGroupsResult,
  ReactionMutationResult,
  ReactionSummary,
  RemoveReactionQuery,
  TargetType
} from "./model";

function reactionSummaries(
  targetCol: typeof reactions.postId | typeof reactions.commentId,
  targetIds: string[],
  viewerId: string
): Map<string, ReactionSummary[]> {
  const result = new Map<string, ReactionSummary[]>();
  if (targetIds.length === 0) return result;

  const reactedByViewerSql = sql<number>`max(${reactions.userId} = ${viewerId})`;

  const rows = db
    .select({
      targetId: targetCol,
      emoji: reactions.emoji,
      count: count(),
      firstAt: min(reactions.createdAt),
      firstRowId: sql<number>`min(rowid)`,
      reactedByViewer: reactedByViewerSql
    })
    .from(reactions)
    .where(inArray(targetCol, targetIds))
    .groupBy(targetCol, reactions.emoji)
    .all();

  const byTarget = new Map<
    string,
    Array<{
      emoji: ReactionEmoji;
      count: number;
      firstAt: number | Date | null;
      firstRowId: number;
      reactedByViewer: boolean;
    }>
  >();

  for (const row of rows) {
    if (!row.targetId) continue;
    let list = byTarget.get(row.targetId);
    if (!list) {
      list = [];
      byTarget.set(row.targetId, list);
    }
    list.push({
      emoji: row.emoji as ReactionEmoji,
      count: row.count,
      firstAt: row.firstAt,
      firstRowId: Number(row.firstRowId),
      reactedByViewer: Boolean(row.reactedByViewer)
    });
  }

  for (const [targetId, list] of byTarget.entries()) {
    list.sort((a, b) => {
      const timeA =
        a.firstAt instanceof Date
          ? a.firstAt.getTime()
          : Number(a.firstAt ?? 0);
      const timeB =
        b.firstAt instanceof Date
          ? b.firstAt.getTime()
          : Number(b.firstAt ?? 0);
      if (timeA !== timeB) return timeA - timeB;
      return a.firstRowId - b.firstRowId;
    });
    result.set(
      targetId,
      list.map(({ emoji, count, reactedByViewer }) => ({
        emoji,
        count,
        reactedByViewer
      }))
    );
  }

  return result;
}

export function reactionSummariesForPosts(
  postIds: string[],
  viewerId: string
): Map<string, ReactionSummary[]> {
  return reactionSummaries(reactions.postId, postIds, viewerId);
}

export function reactionSummariesForComments(
  commentIds: string[],
  viewerId: string
): Map<string, ReactionSummary[]> {
  return reactionSummaries(reactions.commentId, commentIds, viewerId);
}

export function addReaction(
  userId: string,
  body: CreateReactionBody
): ReactionMutationResult {
  if (body.targetType === "post") {
    const post = db
      .select({ id: posts.id })
      .from(posts)
      .where(eq(posts.id, body.targetId))
      .get();
    if (!post) throw notFound("Post not found");
  } else {
    const comment = db
      .select({ id: comments.id, deletedAt: comments.deletedAt })
      .from(comments)
      .where(eq(comments.id, body.targetId))
      .get();
    if (!comment) throw notFound("Comment not found");
    if (comment.deletedAt !== null) {
      throw conflict("Comment was deleted");
    }
  }

  try {
    db.insert(reactions)
      .values({
        userId,
        postId: body.targetType === "post" ? body.targetId : null,
        commentId: body.targetType === "comment" ? body.targetId : null,
        emoji: body.emoji
      })
      .run();
  } catch (err: unknown) {
    const error = err as { code?: string; message?: string };
    if (
      error.code?.startsWith("SQLITE_CONSTRAINT") ||
      error.message?.includes("UNIQUE constraint failed")
    ) {
      throw conflict("Already reacted");
    }
    throw err;
  }

  const targetCol =
    body.targetType === "post" ? reactions.postId : reactions.commentId;
  const fresh =
    reactionSummaries(targetCol, [body.targetId], userId).get(body.targetId) ??
    [];

  return {
    targetType: body.targetType,
    targetId: body.targetId,
    reactions: fresh
  };
}

export function removeReaction(
  userId: string,
  query: RemoveReactionQuery
): ReactionMutationResult {
  const targetCol =
    query.targetType === "post" ? reactions.postId : reactions.commentId;
  const deleted = db
    .delete(reactions)
    .where(
      and(
        eq(targetCol, query.targetId),
        eq(reactions.userId, userId),
        eq(reactions.emoji, query.emoji)
      )
    )
    .returning({ userId: reactions.userId })
    .get();

  if (!deleted) {
    throw notFound("Reaction not found");
  }

  const fresh =
    reactionSummaries(targetCol, [query.targetId], userId).get(
      query.targetId
    ) ?? [];

  return {
    targetType: query.targetType,
    targetId: query.targetId,
    reactions: fresh
  };
}

export function listReactionGroups(
  targetType: TargetType,
  targetId: string
): ReactionGroupsResult {
  if (targetType === "post") {
    const post = db
      .select({ id: posts.id })
      .from(posts)
      .where(eq(posts.id, targetId))
      .get();
    if (!post) throw notFound("Post not found");
  } else {
    const comment = db
      .select({ id: comments.id })
      .from(comments)
      .where(eq(comments.id, targetId))
      .get();
    if (!comment) throw notFound("Comment not found");
  }

  const targetCol =
    targetType === "post" ? reactions.postId : reactions.commentId;
  const rows = db
    .select({
      userId: reactions.userId,
      emoji: reactions.emoji,
      createdAt: reactions.createdAt
    })
    .from(reactions)
    .where(eq(targetCol, targetId))
    .orderBy(asc(reactions.createdAt), asc(sql`rowid`))
    .all();

  const userIds = [...new Set(rows.map(r => r.userId))];
  const usersMap = getUserSummaries(userIds);

  const groupsMap = new Map<
    ReactionEmoji,
    { count: number; users: UserSummary[] }
  >();
  for (const row of rows) {
    const user = usersMap.get(row.userId);
    if (!user) continue;
    const emoji = row.emoji as ReactionEmoji;
    let entry = groupsMap.get(emoji);
    if (!entry) {
      entry = { count: 0, users: [] };
      groupsMap.set(emoji, entry);
    }
    entry.count += 1;
    entry.users.push(user);
  }

  const groups = Array.from(groupsMap.entries()).map(([emoji, data]) => ({
    emoji,
    count: data.count,
    users: data.users
  }));

  return {
    targetType,
    targetId,
    groups
  };
}
