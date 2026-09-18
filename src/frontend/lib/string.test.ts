import { expect, test } from "bun:test";

import { initials } from "./string";

test("initials takes the first two capitalized word starts", () => {
  expect(initials("Ada Lovelace")).toBe("AL");
  expect(initials("grace hopper")).toBe("GH");
  expect(initials("Cher")).toBe("C");
});

test("initials ignores extra words and stray whitespace", () => {
  expect(initials("  John   Ronald Reuel Tolkien ")).toBe("JR");
  expect(initials("   ")).toBe("");
});
