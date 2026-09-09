import { and, count, desc, eq, lt, or } from "drizzle-orm";

import { comments, posts, type Comment } from "@/backend/db/schema";
import { decodeKeysetCursor, encodeKeysetCursor } from "@/backend/lib/cursor";
import { db } from "@/backend/lib/db";
import { notFound } from "@/backend/lib/errors";
import { paginated, type Paginated } from "@/backend/lib/responses";
import type { UserSummary } from "@/backend/modules/users/model";
import { getUserSummaries } from "@/backend/modules/users/service";

import { DEFAULT_PAGE_SIZE } from "./constants";
import type { CommentView, CreateCommentBody } from "./model";

function requirePost(postId: string): void {
  const row = db
    .select({ id: posts.id })
    .from(posts)
    .where(eq(posts.id, postId))
    .get();
  if (!row) throw notFound("Post not found");
}

function toCommentView(row: Comment, author: UserSummary): CommentView {
  return {
    id: row.id,
    body: row.body,
    createdAt: row.createdAt.toISOString(),
    author
  };
}

export function createComment(
  authorId: string,
  body: CreateCommentBody
): CommentView {
  requirePost(body.postId);

  const inserted = db
    .insert(comments)
    .values({
      id: crypto.randomUUID(),
      postId: body.postId,
      authorId,
      body: body.body
    })
    .returning()
    .get();

  const author = getUserSummaries([authorId]).get(authorId);
  if (!author) throw notFound("User not found");
  return toCommentView(inserted, author);
}

export function listComments(
  postId: string,
  opts: { cursor?: string; limit?: number } = {}
): Paginated<CommentView> {
  const limit = opts.limit ?? DEFAULT_PAGE_SIZE;
  requirePost(postId);

  const conditions = [eq(comments.postId, postId)];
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
      .where(eq(comments.postId, postId))
      .get()?.value ?? 0;

  const authorById = getUserSummaries(page.map(row => row.authorId));

  const items = page.flatMap(row => {
    const author = authorById.get(row.authorId);
    return author ? [toCommentView(row, author)] : [];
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
