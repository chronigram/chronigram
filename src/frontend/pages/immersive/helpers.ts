import type { MediaView } from "@/backend/modules/media/model";
import type {
  PostDetailView,
  PostView,
  TimelineItemView
} from "@/backend/modules/posts/model";

import { DRIFT_PX_S, HOLD_MS } from "./constants";

type BasePostItem = TimelineItemView | PostView;

export type ImmersiveSlideRef = {
  postId: string;
  mediaIndex: number;
  totalMedia: number;
  media: MediaView | null;
  placeholder?: string | null;
  post: {
    id: string;
    caption: string;
    createdAt: string;
    mediaCount: number;
    author: {
      id: string;
      name: string;
      username?: string | null;
      avatar?: MediaView | null;
    };
  };
};

export function determineTransitionKind(
  prevSlide: { postId: string } | null,
  nextSlide: { postId: string } | null
): "within" | "cross" {
  if (!prevSlide || !nextSlide) return "cross";
  return prevSlide.postId === nextSlide.postId ? "within" : "cross";
}

type GestureClassificationInput = {
  elapsedMs: number;
  inStream: boolean;
  onCaption: boolean;
  clientX: number;
  stageLeft: number;
  stageWidth: number;
};

type GestureClassificationResult =
  | { type: "hold"; target: "stream" | "clean" }
  | {
      type: "tap";
      action: "open_caption" | "navigate_prev" | "navigate_next" | "dead";
    };

export function classifyGesture(
  input: GestureClassificationInput
): GestureClassificationResult {
  const isHold = input.elapsedMs >= HOLD_MS;
  if (isHold) {
    return {
      type: "hold",
      target: input.inStream ? "stream" : "clean"
    };
  }

  if (input.inStream) {
    return { type: "tap", action: "dead" };
  }
  if (input.onCaption) {
    return { type: "tap", action: "open_caption" };
  }

  const relativeX = input.clientX - input.stageLeft;
  const isLeftThird =
    input.stageWidth > 0 ? relativeX / input.stageWidth < 1 / 3 : false;
  return {
    type: "tap",
    action: isLeftThird ? "navigate_prev" : "navigate_next"
  };
}

export type ImmersivePauseReason =
  | "holdClean"
  | "holdStream"
  | "hover"
  | "reader"
  | "docHidden"
  | "key";

export function shouldPauseVideo(
  reasons: ReadonlySet<ImmersivePauseReason>
): boolean {
  return (
    reasons.has("holdClean") ||
    reasons.has("key") ||
    reasons.has("reader") ||
    reasons.has("docHidden")
  );
}

export function shouldLoopVideoOnEnd(
  reasons: ReadonlySet<ImmersivePauseReason>
): boolean {
  return reasons.has("holdStream") || reasons.has("hover");
}

export function calculateDriftAdvance(opts: {
  dt: number;
  pace?: number;
  pausesCount: number;
  speedPxPerSec?: number;
}): number {
  if (opts.pausesCount > 0) return 0;
  const dt = Math.min(64, Math.max(0, opts.dt));
  const pace = opts.pace ?? 1;
  const speed = opts.speedPxPerSec ?? DRIFT_PX_S;
  return (speed * pace * dt) / 1000;
}

export function isRowOutOfMask(params: {
  maskHeight: number;
  trackBottomInset: number;
  ty: number;
  trackHeight: number;
  rowOffsetTop: number;
  rowOffsetHeight: number;
}): boolean {
  const rowBottom =
    params.maskHeight -
    params.trackBottomInset +
    params.ty -
    (params.trackHeight - params.rowOffsetTop - params.rowOffsetHeight);
  return rowBottom < 0;
}

export function avatarTint(name: string): string {
  let h = 7;
  for (const c of name) {
    h = (h * 31 + c.charCodeAt(0)) % 360;
  }
  return `oklch(0.52 0.1 ${h})`;
}

export type ImmersiveFeedMode =
  | { type: "timeline" }
  | { type: "user"; username: string };

export function parseImmersiveParams(
  searchParams: URLSearchParams
): ImmersiveFeedMode {
  const username = searchParams.get("user")?.trim() ?? "";
  if (username) {
    return { type: "user", username };
  }
  return { type: "timeline" };
}

export function flattenSlides(
  posts: BasePostItem[],
  detailMap: Map<string, PostDetailView | null>,
  fallbackAuthor?: {
    id: string;
    name: string;
    username?: string | null;
    avatar?: MediaView | null;
  }
): ImmersiveSlideRef[] {
  const slides: ImmersiveSlideRef[] = [];

  for (const post of posts) {
    const detail = detailMap.get(post.id);
    if (detail === null) {
      // 404 / deleted post: drop post entirely
      continue;
    }

    const postAuthor = detail?.author ??
      ("author" in post ? (post as TimelineItemView).author : null) ??
      fallbackAuthor ?? {
        id: "",
        name: "",
        username: null,
        avatar: null
      };

    const mediaList = detail?.media;
    if (mediaList && mediaList.length > 0) {
      mediaList.forEach((media, mi) => {
        slides.push({
          postId: post.id,
          mediaIndex: mi,
          totalMedia: mediaList.length,
          media,
          placeholder: mi === 0 ? post.cover?.placeholder : null,
          post: {
            id: post.id,
            caption: detail?.caption ?? post.caption,
            createdAt: detail?.createdAt ?? post.createdAt,
            mediaCount: mediaList.length,
            author: postAuthor
          }
        });
      });
    } else {
      const count = post.mediaCount > 0 ? post.mediaCount : 1;
      for (let mi = 0; mi < count; mi++) {
        slides.push({
          postId: post.id,
          mediaIndex: mi,
          totalMedia: count,
          media: mi === 0 ? post.cover : null,
          placeholder: post.cover?.placeholder ?? null,
          post: {
            id: post.id,
            caption: post.caption,
            createdAt: post.createdAt,
            mediaCount: count,
            author: postAuthor
          }
        });
      }
    }
  }

  return slides;
}

export function calculateIsAtEnd(params: {
  isFeedLoading: boolean;
  slideCount: number;
  currentSlideIndex: number;
  hasNextPage: boolean;
}): boolean {
  if (params.isFeedLoading) return false;
  if (params.slideCount === 0) return true;
  return params.currentSlideIndex >= params.slideCount && !params.hasNextPage;
}

export type SlidePosition =
  | { postId: string; mediaIndex: number }
  | { after: { postId: string; mediaIndex: number } }
  | "end"
  | null;

export function resolveSlideIndex(
  position: SlidePosition,
  slides: { postId: string; mediaIndex: number }[],
  fallbackIndex = 0
): number {
  if (position === "end") {
    return slides.length;
  }
  if (!position) {
    return 0;
  }
  if ("after" in position) {
    const idx = slides.findIndex(
      s =>
        s.postId === position.after.postId &&
        s.mediaIndex === position.after.mediaIndex
    );
    if (idx !== -1) {
      return idx + 1;
    }
    return Math.min(Math.max(0, slides.length - 1), fallbackIndex);
  }
  const idx = slides.findIndex(
    s => s.postId === position.postId && s.mediaIndex === position.mediaIndex
  );
  if (idx !== -1) {
    return idx;
  }
  return Math.min(Math.max(0, slides.length - 1), fallbackIndex);
}
