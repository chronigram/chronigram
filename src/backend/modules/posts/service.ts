import {
  and,
  asc,
  count,
  desc,
  eq,
  inArray,
  isNotNull,
  lt,
  or
} from "drizzle-orm";

import {
  comments,
  media,
  postMedia,
  posts,
  profiles,
  type Media,
  type Post
} from "@/backend/db/schema";
import { decodeKeysetCursor, encodeKeysetCursor } from "@/backend/lib/cursor";
import { db } from "@/backend/lib/db";
import { badRequest, forbidden, notFound } from "@/backend/lib/errors";
import { paginated, type Paginated } from "@/backend/lib/responses";
import { retireUnreferencedMedia } from "@/backend/modules/media/cleanup";
import { toMediaView } from "@/backend/modules/media/service";
import type { ReactionSummary } from "@/backend/modules/reactions/model";
import { reactionSummariesForPosts } from "@/backend/modules/reactions/service";
import { getUserSummaries } from "@/backend/modules/users/service";
import { DEFAULT_LETTERBOX_STYLE } from "@/shared/media";
import { normalizeUsername } from "@/shared/users";

import { DEFAULT_PAGE_SIZE } from "./constants";
import type {
  CreatePostBody,
  DeletePostResult,
  PostDetailView,
  PostView,
  TimelineItemView,
  UpdatePostBody
} from "./model";

function toPostView(
  post: Post,
  cover: Media,
  mediaCount: number,
  reactions: ReactionSummary[] = []
): PostView {
  return {
    id: post.id,
    caption: post.caption,
    createdAt: post.createdAt.toISOString(),
    letterboxStyle: post.letterboxStyle,
    mediaCount,
    cover: toMediaView(cover),
    reactions
  };
}

function coversByPostId(
  postIds: string[]
): Map<string, { cover: Media; count: number }> {
  const covers = new Map<string, { cover: Media; count: number }>();
  if (postIds.length === 0) return covers;

  const linked = db
    .select({ postId: postMedia.postId, media })
    .from(postMedia)
    .innerJoin(media, eq(media.id, postMedia.mediaId))
    .where(inArray(postMedia.postId, postIds))
    .orderBy(asc(postMedia.postId), asc(postMedia.position))
    .all();
  for (const row of linked) {
    const entry = covers.get(row.postId);
    if (entry) entry.count += 1;
    else covers.set(row.postId, { cover: row.media, count: 1 });
  }
  return covers;
}

export function getPost(postId: string, viewerId: string): PostDetailView {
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

  const author = getUserSummaries([post.authorId]).get(post.authorId);
  if (!author) throw notFound("User not found");

  const reactions =
    reactionSummariesForPosts([post.id], viewerId).get(post.id) ?? [];

  return {
    id: post.id,
    caption: post.caption,
    createdAt: post.createdAt.toISOString(),
    letterboxStyle: post.letterboxStyle,
    author,
    media: mediaRows.map(row => toMediaView(row.media)),
    reactions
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

  const authorProfile = db
    .select({ letterboxStyle: profiles.letterboxStyle })
    .from(profiles)
    .where(eq(profiles.userId, authorId))
    .get();
  const letterboxStyle =
    authorProfile?.letterboxStyle ?? DEFAULT_LETTERBOX_STYLE;

  const postId = crypto.randomUUID();
  const post = db.transaction(tx => {
    const inserted = tx
      .insert(posts)
      .values({ id: postId, authorId, caption, letterboxStyle })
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
  opts: { cursor?: string; limit?: number } = {},
  viewerId: string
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

  const coverByPost = coversByPostId(page.map(post => post.id));
  const reactionsByPost = reactionSummariesForPosts(
    page.map(post => post.id),
    viewerId
  );

  // Posts whose media are gone (cascade) have no cover and can't fill the
  // schema — skip rather than fail the whole grid.
  const items = page.flatMap(post => {
    const entry = coverByPost.get(post.id);
    return entry
      ? [
          toPostView(
            post,
            entry.cover,
            entry.count,
            reactionsByPost.get(post.id) ?? []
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

export function listTimeline(
  opts: { cursor?: string; limit?: number } = {},
  viewerId: string
): Paginated<TimelineItemView> {
  const limit = opts.limit ?? DEFAULT_PAGE_SIZE;

  let keyset;
  if (opts.cursor) {
    const cursor = decodeKeysetCursor(opts.cursor);
    const createdAt = new Date(cursor.c * 1000);
    keyset = or(
      lt(posts.createdAt, createdAt),
      and(eq(posts.createdAt, createdAt), lt(posts.id, cursor.i))
    );
  }

  // Fetch limit+1 as a next-page probe.
  const rows = db
    .select()
    .from(posts)
    .where(keyset)
    .orderBy(desc(posts.createdAt), desc(posts.id))
    .limit(limit + 1)
    .all();
  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;

  const total = db.select({ value: count() }).from(posts).get()?.value ?? 0;

  const coverByPost = coversByPostId(page.map(post => post.id));
  const authors = getUserSummaries(page.map(post => post.authorId));
  const reactionsByPost = reactionSummariesForPosts(
    page.map(post => post.id),
    viewerId
  );

  const items = page.flatMap(post => {
    const entry = coverByPost.get(post.id);
    const author = authors.get(post.authorId);
    return entry && author
      ? [
          {
            ...toPostView(
              post,
              entry.cover,
              entry.count,
              reactionsByPost.get(post.id) ?? []
            ),
            author
          }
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

export function deletePost(actorId: string, postId: string): DeletePostResult {
  const post = db.select().from(posts).where(eq(posts.id, postId)).get();
  if (!post) throw notFound("Post not found");

  if (post.authorId !== actorId) {
    throw forbidden("You can only delete your own posts");
  }

  db.transaction(tx => {
    const postMediaIds = tx
      .select({ mediaId: postMedia.mediaId })
      .from(postMedia)
      .where(eq(postMedia.postId, postId))
      .all()
      .map(row => row.mediaId);

    const commentMediaIds = tx
      .select({ mediaId: comments.mediaId })
      .from(comments)
      .where(and(eq(comments.postId, postId), isNotNull(comments.mediaId)))
      .all()
      .flatMap(row => (row.mediaId ? [row.mediaId] : []));

    tx.delete(posts).where(eq(posts.id, postId)).run();

    for (const mediaId of postMediaIds) {
      retireUnreferencedMedia(tx, mediaId);
    }
    for (const mediaId of commentMediaIds) {
      retireUnreferencedMedia(tx, mediaId);
    }
  });

  return { postId };
}

export function updatePostLetterbox(
  authorId: string,
  postId: string,
  body: UpdatePostBody
): PostView {
  const post = db.select().from(posts).where(eq(posts.id, postId)).get();
  if (!post) throw notFound("Post not found");

  if (post.authorId !== authorId) {
    throw forbidden("You can only edit your own posts");
  }

  const updated = db
    .update(posts)
    .set({ letterboxStyle: body.letterboxStyle })
    .where(eq(posts.id, postId))
    .returning()
    .get();

  const entry = coversByPostId([postId]).get(postId);
  if (!entry) throw notFound("Post not found");

  return toPostView(updated, entry.cover, entry.count);
}
