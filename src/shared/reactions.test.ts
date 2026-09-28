import { describe, expect, test } from "bun:test";

import {
  REACTION_EMOJIS,
  REACTION_EMOJI_MESSAGE,
  reactionEmojiSchema
} from "./reactions";

describe("shared reaction schema", () => {
  test("accepts exactly the 8 curated emojis", () => {
    expect(REACTION_EMOJIS).toHaveLength(8);
    for (const emoji of REACTION_EMOJIS) {
      expect(reactionEmojiSchema.parse(emoji)).toBe(emoji);
    }
  });

  test("rejects unsupported emojis and other strings", () => {
    const invalidValues = ["", "🚀", "😍", "hello", "❤️😂", "👍 "];
    for (const val of invalidValues) {
      const res = reactionEmojiSchema.safeParse(val);
      expect(res.success).toBe(false);
      if (!res.success) {
        expect(res.error.issues[0]?.message).toBe(REACTION_EMOJI_MESSAGE);
      }
    }
  });
});
