import { and, count, desc, eq, inArray, lt, or } from "drizzle-orm";

import {
  comments,
  media,
  posts,
  profiles,
  user,
  type Comment
} from "@/backend/db/schema";
import { decodeKeysetCursor, encodeKeysetCursor } from "@/backend/lib/cursor";
import { db } from "@/backend/lib/db";
import { notFound } from "@/backend/lib/errors";
import { paginated, type Paginated } from "@/backend/lib/responses";
import { toMediaView } from "@/backend/modules/media/service";
import type { PostAuthor } from "@/backend/modules/posts/model";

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

type AuthorRow = {
  user: typeof user.$inferSelect;
  profile: typeof profiles.$inferSelect | null;
};

function resolveAuthors(authorIds: string[]): Map<string, PostAuthor> {
  const unique = [...new Set(authorIds)];
  const rows: AuthorRow[] = unique.length
    ? db
        .select({ user, profile: profiles })
        .from(user)
        .leftJoin(profiles, eq(profiles.userId, user.id))
        .where(inArray(user.id, unique))
        .all()
    : [];

  const avatarIds = rows
    .map(row => row.profile?.avatarMediaId)
    .filter((id): id is string => Boolean(id));
  const avatarRows = avatarIds.length
    ? db.select().from(media).where(inArray(media.id, avatarIds)).all()
    : [];
  const avatarById = new Map(avatarRows.map(row => [row.id, toMediaView(row)]));

  const authors = new Map<string, PostAuthor>();
  for (const row of rows) {
    const avatarId = row.profile?.avatarMediaId ?? null;
    authors.set(row.user.id, {
      id: row.user.id,
      name: row.user.name,
      username: row.profile?.username ?? null,
      avatar: avatarId ? (avatarById.get(avatarId) ?? null) : null
    });
  }
  return authors;
}

function toCommentView(row: Comment, author: PostAuthor): CommentView {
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

  const author = resolveAuthors([authorId]).get(authorId);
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

  const authorById = resolveAuthors(page.map(row => row.authorId));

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
