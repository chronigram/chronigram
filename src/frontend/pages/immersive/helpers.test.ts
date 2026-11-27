import { describe, expect, test } from "bun:test";

import type { MediaView } from "@/backend/modules/media/model";
import type {
  PostDetailView,
  TimelineItemView
} from "@/backend/modules/posts/model";

import { HOLD_MS } from "./constants";
import {
  avatarTint,
  calculateDriftAdvance,
  calculateIsAtEnd,
  classifyGesture,
  determineTransitionKind,
  flattenSlides,
  type ImmersivePauseReason,
  isRowOutOfMask,
  parseImmersiveParams,
  resolveSlideIndex,
  shouldLoopVideoOnEnd,
  shouldPauseVideo
} from "./helpers";

const mockMedia: MediaView = {
  id: "m-1",
  path: "photos/1.webp",
  mimeType: "image/webp",
  sizeBytes: 1024,
  width: 1200,
  height: 800,
  kind: "image",
  durationMs: null,
  codec: null,
  rotation: null,
  animated: false,
  variants: { thumb: "photos/1_thumb.webp", small: "photos/1_small.webp" },
  placeholder: "data:image/webp;base64,placeholder",
  createdAt: "2026-11-01T10:00:00Z"
};

const mockPost1: TimelineItemView = {
  id: "post-1",
  caption: "First post",
  createdAt: "2026-11-01T10:00:00Z",
  letterboxStyle: "transparent",
  mediaCount: 2,
  cover: mockMedia,
  reactions: [],
  author: {
    id: "user-1",
    name: "Alice",
    username: "alice",
    avatar: null
  }
};

const mockPost2: TimelineItemView = {
  id: "post-2",
  caption: "Second post",
  createdAt: "2026-11-01T11:00:00Z",
  letterboxStyle: "transparent",
  mediaCount: 1,
  cover: mockMedia,
  reactions: [],
  author: {
    id: "user-2",
    name: "Bob",
    username: "bob",
    avatar: null
  }
};

describe("determineTransitionKind", () => {
  test("returns 'cross' when either slide is null", () => {
    expect(determineTransitionKind(null, { postId: "p1" })).toBe("cross");
    expect(determineTransitionKind({ postId: "p1" }, null)).toBe("cross");
    expect(determineTransitionKind(null, null)).toBe("cross");
  });

  test("returns 'within' when postIds match", () => {
    expect(determineTransitionKind({ postId: "p1" }, { postId: "p1" })).toBe(
      "within"
    );
  });

  test("returns 'cross' when postIds differ", () => {
    expect(determineTransitionKind({ postId: "p1" }, { postId: "p2" })).toBe(
      "cross"
    );
  });
});

describe("classifyGesture (hold-vs-tap at the 220ms boundary)", () => {
  const stage = { stageLeft: 0, stageWidth: 900 };

  test("classifies as tap when elapsed < 220ms", () => {
    // left third tap
    expect(
      classifyGesture({
        elapsedMs: HOLD_MS - 1,
        inStream: false,
        onCaption: false,
        clientX: 100,
        ...stage
      })
    ).toEqual({ type: "tap", action: "navigate_prev" });

    // rest of photo tap
    expect(
      classifyGesture({
        elapsedMs: HOLD_MS - 1,
        inStream: false,
        onCaption: false,
        clientX: 500,
        ...stage
      })
    ).toEqual({ type: "tap", action: "navigate_next" });

    // caption tap
    expect(
      classifyGesture({
        elapsedMs: HOLD_MS - 1,
        inStream: false,
        onCaption: true,
        clientX: 500,
        ...stage
      })
    ).toEqual({ type: "tap", action: "open_caption" });

    // comment stream tap
    expect(
      classifyGesture({
        elapsedMs: HOLD_MS - 1,
        inStream: true,
        onCaption: false,
        clientX: 200,
        ...stage
      })
    ).toEqual({ type: "tap", action: "dead" });
  });

  test("classifies as hold exactly at 220ms and above", () => {
    // Exactly at HOLD_MS
    expect(
      classifyGesture({
        elapsedMs: HOLD_MS,
        inStream: false,
        onCaption: false,
        clientX: 100,
        ...stage
      })
    ).toEqual({ type: "hold", target: "clean" });

    // Above HOLD_MS in comment stream
    expect(
      classifyGesture({
        elapsedMs: HOLD_MS + 50,
        inStream: true,
        onCaption: false,
        clientX: 200,
        ...stage
      })
    ).toEqual({ type: "hold", target: "stream" });
  });
});

describe("calculateDriftAdvance (frozen under each pause reason)", () => {
  test("advances proportionally to dt and speed when pausesCount is 0", () => {
    // 16ms dt at 22 px/s -> (22 * 1 * 16) / 1000 = 0.352px
    const advance = calculateDriftAdvance({ dt: 16, pausesCount: 0 });
    expect(advance).toBeCloseTo(0.352, 4);

    // with 2.0 pace
    const fastAdvance = calculateDriftAdvance({
      dt: 16,
      pace: 2,
      pausesCount: 0
    });
    expect(fastAdvance).toBeCloseTo(0.704, 4);
  });

  test("is frozen (0 advance) when pausesCount > 0", () => {
    expect(calculateDriftAdvance({ dt: 16, pausesCount: 1 })).toBe(0);
    expect(calculateDriftAdvance({ dt: 16, pausesCount: 2 })).toBe(0);
    expect(calculateDriftAdvance({ dt: 32, pausesCount: 1 })).toBe(0);
  });
});

describe("isRowOutOfMask (prune threshold)", () => {
  test("returns false when row bottom is still inside the mask", () => {
    // rowBottom = maskHeight (400) - inset (14) + ty (0) - (trackHeight (500) - offsetTop (200) - offsetHeight (80))
    // = 386 - (500 - 280) = 386 - 220 = 166 >= 0 -> inside mask
    expect(
      isRowOutOfMask({
        maskHeight: 400,
        trackBottomInset: 14,
        ty: 0,
        trackHeight: 500,
        rowOffsetTop: 200,
        rowOffsetHeight: 80
      })
    ).toBe(false);
  });

  test("returns true when row bottom has scrolled completely above the mask", () => {
    // row near top of tall track that drifted far up:
    // rowBottom = 400 - 14 + 0 - (500 - 10 - 40) = 386 - 450 = -64 < 0 -> pruned
    expect(
      isRowOutOfMask({
        maskHeight: 400,
        trackBottomInset: 14,
        ty: 0,
        trackHeight: 500,
        rowOffsetTop: 10,
        rowOffsetHeight: 40
      })
    ).toBe(true);
  });
});

describe("flattenSlides", () => {
  test("expands posts by mediaCount when detail is not loaded", () => {
    const detailMap = new Map();
    const slides = flattenSlides([mockPost1, mockPost2], detailMap);

    expect(slides).toHaveLength(3);
    expect(slides[0]!.postId).toBe("post-1");
    expect(slides[0]!.mediaIndex).toBe(0);
    expect(slides[0]!.media).toBe(mockMedia);

    expect(slides[1]!.postId).toBe("post-1");
    expect(slides[1]!.mediaIndex).toBe(1);
    expect(slides[1]!.media).toBeNull(); // not loaded yet

    expect(slides[2]!.postId).toBe("post-2");
    expect(slides[2]!.mediaIndex).toBe(0);
    expect(slides[2]!.media).toBe(mockMedia);
  });

  test("uses detailed media when detail is loaded", () => {
    const detailMap = new Map<string, PostDetailView | null>([
      [
        "post-1",
        {
          id: "post-1",
          caption: "Detail caption",
          createdAt: "2026-11-01T10:00:00Z",
          letterboxStyle: "transparent",
          author: mockPost1.author,
          media: [
            mockMedia,
            { ...mockMedia, id: "m-2", path: "photos/2.webp" }
          ],
          reactions: []
        }
      ]
    ]);

    const slides = flattenSlides([mockPost1], detailMap);
    expect(slides).toHaveLength(2);
    expect(slides[0]!.media?.id).toBe("m-1");
    expect(slides[1]!.media?.id).toBe("m-2");
    expect(slides[0]!.post.caption).toBe("Detail caption");
  });

  test("drops 404/deleted posts (detail === null)", () => {
    const detailMap = new Map<string, PostDetailView | null>([
      ["post-1", null], // deleted post
      [
        "post-2",
        {
          id: "post-2",
          caption: "Second post",
          createdAt: "2026-11-01T11:00:00Z",
          letterboxStyle: "transparent",
          author: mockPost2.author,
          media: [mockMedia],
          reactions: []
        }
      ]
    ]);

    const slides = flattenSlides([mockPost1, mockPost2], detailMap);
    expect(slides).toHaveLength(1);
    expect(slides[0]!.postId).toBe("post-2");
  });
});

describe("avatarTint", () => {
  test("returns deterministic oklch string for a given name", () => {
    const tint1 = avatarTint("Alice");
    const tint2 = avatarTint("Alice");
    const tint3 = avatarTint("Bob");

    expect(tint1).toBe(tint2);
    expect(tint1).toMatch(/^oklch\(0\.52 0\.1 \d+\)$/);
    expect(tint1).not.toBe(tint3);
  });
});

describe("parseImmersiveParams", () => {
  test("defaults to timeline when no params provided", () => {
    expect(parseImmersiveParams(new URLSearchParams(""))).toEqual({
      type: "timeline"
    });
  });

  test("returns timeline when feed=timeline explicitly provided", () => {
    expect(parseImmersiveParams(new URLSearchParams("feed=timeline"))).toEqual({
      type: "timeline"
    });
  });

  test("returns user mode with valid username", () => {
    expect(parseImmersiveParams(new URLSearchParams("user=alice"))).toEqual({
      type: "user",
      username: "alice"
    });
  });

  test("falls back to timeline when ?user= is empty or whitespace", () => {
    expect(parseImmersiveParams(new URLSearchParams("user="))).toEqual({
      type: "timeline"
    });
    expect(parseImmersiveParams(new URLSearchParams("user"))).toEqual({
      type: "timeline"
    });
    expect(parseImmersiveParams(new URLSearchParams("user=%20%20"))).toEqual({
      type: "timeline"
    });
  });

  test("falls back to timeline when feed=user is provided without username", () => {
    expect(parseImmersiveParams(new URLSearchParams("feed=user"))).toEqual({
      type: "timeline"
    });
    expect(
      parseImmersiveParams(new URLSearchParams("feed=user&user="))
    ).toEqual({
      type: "timeline"
    });
  });

  test("prefers user mode when ?user= has value even with feed param", () => {
    expect(
      parseImmersiveParams(new URLSearchParams("feed=timeline&user=bob"))
    ).toEqual({
      type: "user",
      username: "bob"
    });
  });
});

describe("calculateIsAtEnd", () => {
  test("returns false while the feed is still loading regardless of slideCount", () => {
    expect(
      calculateIsAtEnd({
        isFeedLoading: true,
        slideCount: 0,
        currentSlideIndex: 0,
        hasNextPage: false
      })
    ).toBe(false);

    expect(
      calculateIsAtEnd({
        isFeedLoading: true,
        slideCount: 5,
        currentSlideIndex: 5,
        hasNextPage: false
      })
    ).toBe(false);
  });

  test("returns true for empty feed when loading completes", () => {
    expect(
      calculateIsAtEnd({
        isFeedLoading: false,
        slideCount: 0,
        currentSlideIndex: 0,
        hasNextPage: false
      })
    ).toBe(true);
  });

  test("returns false while viewing slides inside bounds", () => {
    expect(
      calculateIsAtEnd({
        isFeedLoading: false,
        slideCount: 5,
        currentSlideIndex: 0,
        hasNextPage: true
      })
    ).toBe(false);

    expect(
      calculateIsAtEnd({
        isFeedLoading: false,
        slideCount: 5,
        currentSlideIndex: 4,
        hasNextPage: false
      })
    ).toBe(false);
  });

  test("returns false when outrunning page loading while hasNextPage is true", () => {
    expect(
      calculateIsAtEnd({
        isFeedLoading: false,
        slideCount: 5,
        currentSlideIndex: 5,
        hasNextPage: true
      })
    ).toBe(false);
  });

  test("returns true only when at or past slideCount and !hasNextPage", () => {
    expect(
      calculateIsAtEnd({
        isFeedLoading: false,
        slideCount: 5,
        currentSlideIndex: 5,
        hasNextPage: false
      })
    ).toBe(true);

    expect(
      calculateIsAtEnd({
        isFeedLoading: false,
        slideCount: 5,
        currentSlideIndex: 6,
        hasNextPage: false
      })
    ).toBe(true);
  });
});

describe("resolveSlideIndex", () => {
  const slides = [
    { postId: "p1", mediaIndex: 0 },
    { postId: "p1", mediaIndex: 1 },
    { postId: "p2", mediaIndex: 0 },
    { postId: "p3", mediaIndex: 0 }
  ];

  test("resolves index for a valid slide position", () => {
    expect(resolveSlideIndex({ postId: "p1", mediaIndex: 0 }, slides)).toBe(0);
    expect(resolveSlideIndex({ postId: "p1", mediaIndex: 1 }, slides)).toBe(1);
    expect(resolveSlideIndex({ postId: "p2", mediaIndex: 0 }, slides)).toBe(2);
    expect(resolveSlideIndex({ postId: "p3", mediaIndex: 0 }, slides)).toBe(3);
  });

  test("returns slides.length when position is 'end'", () => {
    expect(resolveSlideIndex("end", slides)).toBe(4);
  });

  test("returns 0 when position is null", () => {
    expect(resolveSlideIndex(null, slides)).toBe(0);
  });

  test("anchors to the same slide when new posts are prepended", () => {
    // 2 new slides prepended
    const updatedSlides = [
      { postId: "new1", mediaIndex: 0 },
      { postId: "new2", mediaIndex: 0 },
      ...slides
    ];

    // User was viewing p2:0 (previously at index 2, now at index 4)
    const position = { postId: "p2", mediaIndex: 0 };
    expect(resolveSlideIndex(position, updatedSlides)).toBe(4);
  });

  test("falls back to clamped fallback index if the post was deleted", () => {
    const position = { postId: "deleted_post", mediaIndex: 0 };
    expect(resolveSlideIndex(position, slides, 2)).toBe(2);
    expect(resolveSlideIndex(position, slides, 10)).toBe(3);
  });

  test("resolves to next index for an 'after' position while awaiting new slides", () => {
    // p3:0 is at index 3, so after p3:0 resolves to 4 (slides.length)
    const position = { after: { postId: "p3", mediaIndex: 0 } };
    expect(resolveSlideIndex(position, slides)).toBe(4);
  });

  test("resolves to first newly loaded slide when next page lands and stays anchored", () => {
    const position = { after: { postId: "p3", mediaIndex: 0 } };

    // Next page arrives with p4
    const page2Slides = [
      ...slides,
      { postId: "p4", mediaIndex: 0 },
      { postId: "p4", mediaIndex: 1 }
    ];
    // p3 is at index 3, so index 4 is the first new photo (p4:0)
    expect(resolveSlideIndex(position, page2Slides)).toBe(4);

    // Another page arrives with p5
    const page3Slides = [...page2Slides, { postId: "p5", mediaIndex: 0 }];
    // Still resolves to index 4 (p4:0), does not skip ahead
    expect(resolveSlideIndex(position, page3Slides)).toBe(4);
  });

  test("falls back to clamped fallback index if the 'after' post was deleted", () => {
    const position = { after: { postId: "deleted_post", mediaIndex: 0 } };
    expect(resolveSlideIndex(position, slides, 2)).toBe(2);
    expect(resolveSlideIndex(position, slides, 10)).toBe(3);
  });
});

describe("shouldPauseVideo", () => {
  test("returns false for empty set and comment-only pause reasons", () => {
    expect(shouldPauseVideo(new Set())).toBe(false);
    expect(
      shouldPauseVideo(new Set<ImmersivePauseReason>(["holdStream"]))
    ).toBe(false);
    expect(shouldPauseVideo(new Set<ImmersivePauseReason>(["hover"]))).toBe(
      false
    );
    expect(
      shouldPauseVideo(new Set<ImmersivePauseReason>(["holdStream", "hover"]))
    ).toBe(false);
  });

  test("returns true for holdClean, key, reader, and docHidden individually", () => {
    const videoPauseReasons: ImmersivePauseReason[] = [
      "holdClean",
      "key",
      "reader",
      "docHidden"
    ];
    for (const reason of videoPauseReasons) {
      expect(shouldPauseVideo(new Set<ImmersivePauseReason>([reason]))).toBe(
        true
      );
    }
  });

  test("returns true when video pause reasons are combined with comment reasons", () => {
    expect(
      shouldPauseVideo(new Set<ImmersivePauseReason>(["holdStream", "key"]))
    ).toBe(true);
    expect(
      shouldPauseVideo(new Set<ImmersivePauseReason>(["hover", "reader"]))
    ).toBe(true);
    expect(
      shouldPauseVideo(
        new Set<ImmersivePauseReason>(["holdStream", "hover", "docHidden"])
      )
    ).toBe(true);
    expect(
      shouldPauseVideo(new Set<ImmersivePauseReason>(["hover", "holdClean"]))
    ).toBe(true);
  });
});

describe("shouldLoopVideoOnEnd", () => {
  test("returns false for empty set and non-comment pause reasons", () => {
    expect(shouldLoopVideoOnEnd(new Set())).toBe(false);
    expect(
      shouldLoopVideoOnEnd(
        new Set<ImmersivePauseReason>([
          "holdClean",
          "key",
          "reader",
          "docHidden"
        ])
      )
    ).toBe(false);
  });

  test("returns true for holdStream, hover, and both together", () => {
    expect(
      shouldLoopVideoOnEnd(new Set<ImmersivePauseReason>(["holdStream"]))
    ).toBe(true);
    expect(shouldLoopVideoOnEnd(new Set<ImmersivePauseReason>(["hover"]))).toBe(
      true
    );
    expect(
      shouldLoopVideoOnEnd(
        new Set<ImmersivePauseReason>(["holdStream", "hover"])
      )
    ).toBe(true);
  });
});
