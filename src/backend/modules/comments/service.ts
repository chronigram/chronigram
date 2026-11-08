import {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  inArray,
  isNull,
  lt,
  or,
  sql
} from "drizzle-orm";

import { comments, media, posts, type Comment } from "@/backend/db/schema";
import { decodeKeysetCursor, encodeKeysetCursor } from "@/backend/lib/cursor";
import { db } from "@/backend/lib/db";
import {
  badRequest,
  conflict,
  forbidden,
  notFound
} from "@/backend/lib/errors";
import { paginated, type Paginated } from "@/backend/lib/responses";
import { retireUnreferencedMedia } from "@/backend/modules/media/cleanup";
import type { MediaView } from "@/backend/modules/media/model";
import { getMediaViews } from "@/backend/modules/media/service";
import type { ReactionSummary } from "@/backend/modules/reactions/model";
import { reactionSummariesForComments } from "@/backend/modules/reactions/service";
import type { UserSummary } from "@/backend/modules/users/model";
import { getUserSummaries } from "@/backend/modules/users/service";

import { DEFAULT_PAGE_SIZE } from "./constants";
import type {
  CommentOrder,
  CommentView,
  CreateCommentBody,
  DeleteCommentResult,
  ReplyView
} from "./model";

function keysetAfter(cursor: string) {
  const { c, i } = decodeKeysetCursor(cursor);
  const createdAt = new Date(c * 1000);
  return or(
    gt(comments.createdAt, createdAt),
    and(eq(comments.createdAt, createdAt), gt(comments.id, i))
  )!;
}

function keysetBefore(cursor: string) {
  const { c, i } = decodeKeysetCursor(cursor);
  const createdAt = new Date(c * 1000);
  return or(
    lt(comments.createdAt, createdAt),
    and(eq(comments.createdAt, createdAt), lt(comments.id, i))
  )!;
}

function requirePost(postId: string): void {
  const row = db
    .select({ id: posts.id })
    .from(posts)
    .where(eq(posts.id, postId))
    .get();
  if (!row) throw notFound("Post not found");
}

function toReplyView(
  row: Comment,
  author: UserSummary,
  reactions: ReactionSummary[] = [],
  mediaView: MediaView | null = null
): ReplyView {
  return {
    id: row.id,
    body: row.deletedAt ? "" : row.body,
    createdAt: row.createdAt.toISOString(),
    deletedAt: row.deletedAt ? row.deletedAt.toISOString() : null,
    parentId: row.parentId ?? null,
    replyToId: row.replyToId ?? null,
    author,
    reactions,
    media: row.deletedAt ? null : mediaView
  };
}

function toCommentView(
  row: Comment,
  author: UserSummary,
  replyCount: number,
  reactions: ReactionSummary[] = [],
  mediaView: MediaView | null = null
): CommentView {
  return {
    ...toReplyView(row, author, reactions, mediaView),
    replyCount
  };
}

export function createComment(
  authorId: string,
  body: CreateCommentBody
): CommentView {
  requirePost(body.postId);

  if (body.mediaId) {
    const ownedMedia = db
      .select({ id: media.id })
      .from(media)
      .where(and(eq(media.id, body.mediaId), eq(media.uploaderId, authorId)))
      .get();
    if (!ownedMedia) {
      throw badRequest("Invalid comment image", [
        {
          field: "mediaId",
          message: "Image must be uploaded by you"
        }
      ]);
    }
  }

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
      mediaId: body.mediaId ?? null,
      body: body.body?.trim() ?? ""
    })
    .returning()
    .get();

  const author = getUserSummaries([authorId]).get(authorId);
  if (!author) throw notFound("User not found");
  const mediaById = body.mediaId
    ? getMediaViews([body.mediaId])
    : new Map<string, MediaView>();
  return toCommentView(
    inserted,
    author,
    0,
    [],
    body.mediaId ? (mediaById.get(body.mediaId) ?? null) : null
  );
}

export function listComments(
  postId: string,
  opts: { cursor?: string; limit?: number; order?: CommentOrder } = {},
  viewerId: string
): Paginated<CommentView> {
  const limit = opts.limit ?? DEFAULT_PAGE_SIZE;
  const order = opts.order ?? "desc";
  requirePost(postId);

  const conditions = [eq(comments.postId, postId), isNull(comments.parentId)];
  if (opts.cursor) {
    conditions.push(
      order === "asc" ? keysetAfter(opts.cursor) : keysetBefore(opts.cursor)
    );
  }

  const rows = db
    .select()
    .from(comments)
    .where(and(...conditions))
    .orderBy(
      ...(order === "asc"
        ? [asc(comments.createdAt), asc(comments.id)]
        : [desc(comments.createdAt), desc(comments.id)])
    )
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
  const countRows = db
    .select({ parentId: comments.parentId, value: count() })
    .from(comments)
    .where(inArray(comments.parentId, rootIds))
    .groupBy(comments.parentId)
    .all();
  const replyCountByRoot = new Map<string, number>(
    countRows.flatMap(r => (r.parentId ? [[r.parentId, r.value]] : []))
  );

  const authorById = getUserSummaries(page.map(row => row.authorId));
  const reactionsByComment = reactionSummariesForComments(
    page.map(r => r.id),
    viewerId
  );
  const mediaIds = page.flatMap(row => (row.mediaId ? [row.mediaId] : []));
  const mediaById = getMediaViews(mediaIds);

  const items = page.flatMap(row => {
    const author = authorById.get(row.authorId);
    if (!author) return [];
    return [
      toCommentView(
        row,
        author,
        replyCountByRoot.get(row.id) ?? 0,
        reactionsByComment.get(row.id) ?? [],
        row.mediaId ? (mediaById.get(row.mediaId) ?? null) : null
      )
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

export function listReplies(
  parentId: string,
  opts: { cursor?: string; limit?: number } = {},
  viewerId: string
): Paginated<ReplyView> {
  const limit = opts.limit ?? DEFAULT_PAGE_SIZE;

  const parent = db
    .select({ id: comments.id, parentId: comments.parentId })
    .from(comments)
    .where(eq(comments.id, parentId))
    .get();
  if (!parent) throw notFound("Comment not found");
  if (parent.parentId !== null) {
    throw badRequest("Parent comment is a reply");
  }

  const conditions = [eq(comments.parentId, parentId)];
  if (opts.cursor) {
    conditions.push(keysetAfter(opts.cursor));
  }

  const rows = db
    .select()
    .from(comments)
    .where(and(...conditions))
    .orderBy(asc(comments.createdAt), asc(comments.id))
    .limit(limit + 1)
    .all();
  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;

  const total =
    db
      .select({ value: count() })
      .from(comments)
      .where(eq(comments.parentId, parentId))
      .get()?.value ?? 0;

  if (page.length === 0) {
    return paginated([], { total });
  }

  const authorById = getUserSummaries(page.map(r => r.authorId));
  const reactionsByComment = reactionSummariesForComments(
    page.map(r => r.id),
    viewerId
  );
  const mediaIds = page.flatMap(r => (r.mediaId ? [r.mediaId] : []));
  const mediaById = getMediaViews(mediaIds);

  const items = page.flatMap(row => {
    const author = authorById.get(row.authorId);
    return author
      ? [
          toReplyView(
            row,
            author,
            reactionsByComment.get(row.id) ?? [],
            row.mediaId ? (mediaById.get(row.mediaId) ?? null) : null
          )
        ]
      : [];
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

  db.transaction(tx => {
    if (row.parentId !== null) {
      tx.delete(comments).where(eq(comments.id, row.id)).run();
      if (row.mediaId) {
        retireUnreferencedMedia(tx, row.mediaId);
      }
      const deletedParentRows = tx.all<{ id: string; media_id: string | null }>(
        sql`DELETE FROM comments WHERE id = ${row.parentId} AND deleted_at IS NOT NULL AND NOT EXISTS (SELECT 1 FROM comments WHERE parent_id = ${row.parentId}) RETURNING id, media_id`
      );
      if (deletedParentRows.length > 0 && deletedParentRows[0]?.media_id) {
        retireUnreferencedMedia(tx, deletedParentRows[0].media_id);
      }
      return;
    }

    const replyCount =
      tx
        .select({ value: count() })
        .from(comments)
        .where(eq(comments.parentId, row.id))
        .get()?.value ?? 0;

    if (replyCount === 0) {
      tx.delete(comments).where(eq(comments.id, row.id)).run();
      if (row.mediaId) {
        retireUnreferencedMedia(tx, row.mediaId);
      }
    } else if (row.deletedAt === null) {
      tx.update(comments)
        .set({ body: "", deletedAt: new Date() })
        .where(eq(comments.id, row.id))
        .run();
    }
  });

  return { commentId };
}
