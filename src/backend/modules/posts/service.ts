import { and, asc, count, desc, eq, inArray, lt, or } from "drizzle-orm";

import {
  media,
  postMedia,
  posts,
  profiles,
  user,
  type Media,
  type Post
} from "@/backend/db/schema";
import { decodeKeysetCursor, encodeKeysetCursor } from "@/backend/lib/cursor";
import { db } from "@/backend/lib/db";
import { badRequest, notFound } from "@/backend/lib/errors";
import { paginated, type Paginated } from "@/backend/lib/responses";
import { getMediaView, toMediaView } from "@/backend/modules/media/service";
import { normalizeUsername } from "@/shared/users";

import { DEFAULT_PAGE_SIZE } from "./constants";
import type {
  CreatePostBody,
  PostAuthor,
  PostDetailView,
  PostView
} from "./model";

function toPostView(post: Post, cover: Media, mediaCount: number): PostView {
  return {
    id: post.id,
    caption: post.caption,
    createdAt: post.createdAt.toISOString(),
    mediaCount,
    cover: toMediaView(cover)
  };
}

export function getPostAuthor(authorId: string): PostAuthor {
  const row = db
    .select({ user, profile: profiles })
    .from(user)
    .leftJoin(profiles, eq(profiles.userId, user.id))
    .where(eq(user.id, authorId))
    .get();
  if (!row) throw notFound("User not found");
  return {
    id: row.user.id,
    name: row.user.name,
    username: row.profile?.username ?? null,
    avatar: row.profile?.avatarMediaId
      ? getMediaView(row.profile.avatarMediaId)
      : null
  };
}

export function getPost(postId: string): PostDetailView {
  const post = db.select().from(posts).where(eq(posts.id, postId)).get();
  if (!post) throw notFound("Post not found");

  const mediaRows = db
    .select({ media })
    .from(postMedia)
    .innerJoin(media, eq(media.id, postMedia.mediaId))
    .where(eq(postMedia.postId, postId))
    .orderBy(asc(postMedia.position))
    .all();

  if (mediaRows.length === 0) throw notFound("Post not found");

  return {
    id: post.id,
    caption: post.caption,
    createdAt: post.createdAt.toISOString(),
    author: getPostAuthor(post.authorId),
    media: mediaRows.map(row => toMediaView(row.media))
  };
}

export function createPost(authorId: string, body: CreatePostBody): PostView {
  const { caption, mediaIds } = body;

  const ownedRows = db
    .select()
    .from(media)
    .where(and(inArray(media.id, mediaIds), eq(media.uploaderId, authorId)))
    .all();
  if (ownedRows.length !== mediaIds.length) {
    throw badRequest("Invalid post photos", [
      {
        field: "mediaIds",
        message: "All photos must be uploaded by you"
      }
    ]);
  }
  const cover = ownedRows.find(row => row.id === mediaIds[0]);
  if (!cover) throw new Error("Cover invariant violated for a new post");

  const postId = crypto.randomUUID();
  const post = db.transaction(tx => {
    const inserted = tx
      .insert(posts)
      .values({ id: postId, authorId, caption })
      .returning()
      .get();
    tx.insert(postMedia)
      .values(
        mediaIds.map((mediaId, position) => ({ postId, mediaId, position }))
      )
      .run();
    return inserted;
  });

  return toPostView(post, cover, mediaIds.length);
}

export function listPostsByAuthor(
  username: string,
  opts: { cursor?: string; limit?: number } = {}
): Paginated<PostView> {
  const limit = opts.limit ?? DEFAULT_PAGE_SIZE;

  const author = db
    .select({ userId: profiles.userId })
    .from(profiles)
    .where(eq(profiles.username, normalizeUsername(username)))
    .get();
  if (!author) throw notFound("User not found");

  const conditions = [eq(posts.authorId, author.userId)];
  if (opts.cursor) {
    const cursor = decodeKeysetCursor(opts.cursor);
    const createdAt = new Date(cursor.c * 1000);
    conditions.push(
      or(
        lt(posts.createdAt, createdAt),
        and(eq(posts.createdAt, createdAt), lt(posts.id, cursor.i))
      )!
    );
  }

  // Fetch limit+1 as a next-page probe.
  const rows = db
    .select()
    .from(posts)
    .where(and(...conditions))
    .orderBy(desc(posts.createdAt), desc(posts.id))
    .limit(limit + 1)
    .all();
  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;

  const total =
    db
      .select({ value: count() })
      .from(posts)
      .where(eq(posts.authorId, author.userId))
      .get()?.value ?? 0;

  const coverByPost = new Map<string, { cover: Media; count: number }>();
  if (page.length > 0) {
    const linked = db
      .select({ postId: postMedia.postId, media })
      .from(postMedia)
      .innerJoin(media, eq(media.id, postMedia.mediaId))
      .where(
        inArray(
          postMedia.postId,
          page.map(post => post.id)
        )
      )
      .orderBy(asc(postMedia.postId), asc(postMedia.position))
      .all();
    for (const row of linked) {
      const entry = coverByPost.get(row.postId);
      if (entry) entry.count += 1;
      else coverByPost.set(row.postId, { cover: row.media, count: 1 });
    }
  }

  // Posts whose media are gone (cascade) have no cover and can't fill the
  // schema — skip rather than fail the whole grid.
  const items = page.flatMap(post => {
    const entry = coverByPost.get(post.id);
    return entry ? [toPostView(post, entry.cover, entry.count)] : [];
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
