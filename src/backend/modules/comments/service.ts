import {
  and,
  count,
  desc,
  eq,
  inArray,
  isNull,
  lt,
  or,
  sql
} from "drizzle-orm";

import { comments, posts, type Comment } from "@/backend/db/schema";
import { decodeKeysetCursor, encodeKeysetCursor } from "@/backend/lib/cursor";
import { db } from "@/backend/lib/db";
import {
  badRequest,
  conflict,
  forbidden,
  notFound
} from "@/backend/lib/errors";
import { paginated, type Paginated } from "@/backend/lib/responses";
import type { UserSummary } from "@/backend/modules/users/model";
import { getUserSummaries } from "@/backend/modules/users/service";

import { DEFAULT_PAGE_SIZE } from "./constants";
import type {
  CommentView,
  CreateCommentBody,
  DeleteCommentResult,
  ReplyView
} from "./model";

function requirePost(postId: string): void {
  const row = db
    .select({ id: posts.id })
    .from(posts)
    .where(eq(posts.id, postId))
    .get();
  if (!row) throw notFound("Post not found");
}

function toReplyView(row: Comment, author: UserSummary): ReplyView {
  return {
    id: row.id,
    body: row.deletedAt ? "" : row.body,
    createdAt: row.createdAt.toISOString(),
    deletedAt: row.deletedAt ? row.deletedAt.toISOString() : null,
    parentId: row.parentId ?? null,
    replyToId: row.replyToId ?? null,
    author
  };
}

function toCommentView(
  row: Comment,
  author: UserSummary,
  repliesInfo: { replyCount: number; replies: ReplyView[] }
): CommentView {
  return {
    ...toReplyView(row, author),
    replyCount: repliesInfo.replyCount,
    replies: repliesInfo.replies
  };
}

export function createComment(
  authorId: string,
  body: CreateCommentBody
): CommentView {
  requirePost(body.postId);

  let parentId: string | null = null;
  let replyToId: string | null = null;

  if (body.parentId) {
    const parent = db
      .select()
      .from(comments)
      .where(eq(comments.id, body.parentId))
      .get();
    if (!parent) throw notFound("Comment not found");
    if (parent.postId !== body.postId) {
      throw badRequest("Parent comment belongs to a different post");
    }
    if (parent.deletedAt !== null) {
      throw conflict("Comment was deleted");
    }

    parentId = parent.parentId ?? parent.id;
    replyToId = parent.parentId ? parent.id : null;
  }

  const inserted = db
    .insert(comments)
    .values({
      id: crypto.randomUUID(),
      postId: body.postId,
      authorId,
      parentId,
      replyToId,
      body: body.body
    })
    .returning()
    .get();

  const author = getUserSummaries([authorId]).get(authorId);
  if (!author) throw notFound("User not found");
  return toCommentView(inserted, author, { replyCount: 0, replies: [] });
}

export function listComments(
  postId: string,
  opts: { cursor?: string; limit?: number } = {}
): Paginated<CommentView> {
  const limit = opts.limit ?? DEFAULT_PAGE_SIZE;
  requirePost(postId);

  const conditions = [eq(comments.postId, postId), isNull(comments.parentId)];
  if (opts.cursor) {
    const cursor = decodeKeysetCursor(opts.cursor);
    const createdAt = new Date(cursor.c * 1000);
    conditions.push(
      or(
        lt(comments.createdAt, createdAt),
        and(eq(comments.createdAt, createdAt), lt(comments.id, cursor.i))
      )!
    );
  }

  const rows = db
    .select()
    .from(comments)
    .where(and(...conditions))
    .orderBy(desc(comments.createdAt), desc(comments.id))
    .limit(limit + 1)
    .all();
  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;

  const total =
    db
      .select({ value: count() })
      .from(comments)
      .where(and(eq(comments.postId, postId), isNull(comments.parentId)))
      .get()?.value ?? 0;

  if (page.length === 0) {
    return paginated([], { total });
  }

  const rootIds = page.map(r => r.id);
  const replyRows = db
    .select()
    .from(comments)
    .where(inArray(comments.parentId, rootIds))
    .orderBy(desc(comments.createdAt), desc(comments.id))
    .all();

  const repliesByParent = new Map<string, Comment[]>();
  for (const reply of replyRows) {
    if (!reply.parentId) continue;
    const list = repliesByParent.get(reply.parentId);
    if (list) {
      list.push(reply);
    } else {
      repliesByParent.set(reply.parentId, [reply]);
    }
  }

  const allAuthorIds = [
    ...page.map(row => row.authorId),
    ...replyRows.map(row => row.authorId)
  ];
  const authorById = getUserSummaries(allAuthorIds);

  const items = page.flatMap(row => {
    const author = authorById.get(row.authorId);
    if (!author) return [];
    const rootReplies = repliesByParent.get(row.id) ?? [];
    const replies: ReplyView[] = rootReplies.flatMap(reply => {
      const replyAuthor = authorById.get(reply.authorId);
      return replyAuthor ? [toReplyView(reply, replyAuthor)] : [];
    });
    return [
      toCommentView(row, author, {
        replyCount: rootReplies.length,
        replies
      })
    ];
  });

  return paginated(items, {
    total,
    ...(hasMore && page.length > 0
      ? {
          nextCursor: encodeKeysetCursor(
            page[page.length - 1]!.createdAt,
            page[page.length - 1]!.id
          )
        }
      : {})
  });
}

export function deleteComment(
  actor: { id: string; isAdmin: boolean },
  commentId: string
): DeleteCommentResult {
  const row = db
    .select()
    .from(comments)
    .where(eq(comments.id, commentId))
    .get();
  if (!row) throw notFound("Comment not found");

  if (row.authorId !== actor.id && !actor.isAdmin) {
    throw forbidden("You can only delete your own comments");
  }

  if (row.parentId !== null) {
    db.delete(comments).where(eq(comments.id, row.id)).run();
    db.run(
      sql`DELETE FROM comments WHERE id = ${row.parentId} AND deleted_at IS NOT NULL AND NOT EXISTS (SELECT 1 FROM comments WHERE parent_id = ${row.parentId})`
    );
    return { commentId };
  }

  const replyCount =
    db
      .select({ value: count() })
      .from(comments)
      .where(eq(comments.parentId, row.id))
      .get()?.value ?? 0;

  if (replyCount === 0) {
    db.delete(comments).where(eq(comments.id, row.id)).run();
  } else if (row.deletedAt === null) {
    db.update(comments)
      .set({ body: "", deletedAt: new Date() })
      .where(eq(comments.id, row.id))
      .run();
  }

  return { commentId };
}
