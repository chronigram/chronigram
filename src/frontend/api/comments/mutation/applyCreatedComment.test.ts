import type { InfiniteData } from "@tanstack/react-query";
import { describe, expect, test } from "bun:test";

import type { Paginated } from "@/backend/lib/responses";
import type { CommentView } from "@/backend/modules/comments/model";

import { prependComment, prependReply } from "./applyCreatedComment";

const mockAuthor = {
  id: "u1",
  name: "User 1",
  username: "user1",
  avatar: null
};

function createCommentView(
  id: string,
  overrides: Partial<CommentView> = {}
): CommentView {
  return {
    id,
    body: "hello",
    createdAt: new Date().toISOString(),
    deletedAt: null,
    parentId: null,
    replyToId: null,
    author: mockAuthor,
    replyCount: 0,
    replies: [],
    ...overrides
  };
}

describe("prependComment", () => {
  test("prepends comment to page 0 and increments total", () => {
    const initial: InfiniteData<Paginated<CommentView>> = {
      pageParams: [undefined],
      pages: [
        {
          items: [createCommentView("c1")],
          total: 1
        }
      ]
    };

    const newComment = createCommentView("c2");
    const result = prependComment(initial, newComment);

    expect(result.pages[0]!.total).toBe(2);
    expect(result.pages[0]!.items.map(c => c.id)).toEqual(["c2", "c1"]);
  });
});

describe("prependReply", () => {
  test("finds root across pages, prepends to replies, and bumps replyCount", () => {
    const root1 = createCommentView("root1");
    const root2 = createCommentView("root2", {
      replyCount: 1,
      replies: [createCommentView("reply-existing", { parentId: "root2" })]
    });

    const initial: InfiniteData<Paginated<CommentView>> = {
      pageParams: [undefined, "cursor2"],
      pages: [
        { items: [root1], total: 2 },
        { items: [root2], total: 2 }
      ]
    };

    const newReply = createCommentView("reply-new", { parentId: "root2" });
    const { data, found } = prependReply(initial, newReply);

    expect(found).toBe(true);
    // Page 0 unchanged
    expect(data.pages[0]!.items[0]!.replyCount).toBe(0);
    // Page 1 root2 has updated replies
    const updatedRoot2 = data.pages[1]!.items[0]!;
    expect(updatedRoot2.replyCount).toBe(2);
    expect(updatedRoot2.replies.map(r => r.id)).toEqual([
      "reply-new",
      "reply-existing"
    ]);
    // Totals remain unchanged
    expect(data.pages[0]!.total).toBe(2);
    expect(data.pages[1]!.total).toBe(2);
  });

  test("returns found: false when root is not in cached pages", () => {
    const root1 = createCommentView("root1");
    const initial: InfiniteData<Paginated<CommentView>> = {
      pageParams: [undefined],
      pages: [{ items: [root1], total: 1 }]
    };

    const reply = createCommentView("reply", { parentId: "unknown-root" });
    const { found } = prependReply(initial, reply);

    expect(found).toBe(false);
  });
});
