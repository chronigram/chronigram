import { describe, expect, test } from "bun:test";

import { MIN_SEARCH_QUERY_LENGTH } from "./constants";
import { searchableQuery } from "./search";

describe("searchableQuery", () => {
  test("returns empty string for empty input", () => {
    expect(searchableQuery("")).toBe("");
  });

  test("returns empty string for whitespace-only input", () => {
    expect(searchableQuery("   ")).toBe("");
    expect(searchableQuery("\t\n")).toBe("");
  });

  test("returns empty string for single character input", () => {
    expect(searchableQuery("a")).toBe("");
    expect(searchableQuery(" a ")).toBe("");
  });

  test("returns trimmed query when length is at least MIN_SEARCH_QUERY_LENGTH", () => {
    expect(searchableQuery("ab")).toBe("ab");
    expect(searchableQuery("  alice  ")).toBe("alice");
  });

  test("honors custom minLength argument defaulting to MIN_SEARCH_QUERY_LENGTH", () => {
    expect(MIN_SEARCH_QUERY_LENGTH).toBe(2);
    expect(searchableQuery("abc", 4)).toBe("");
    expect(searchableQuery("abcd", 4)).toBe("abcd");
    expect(searchableQuery("  abcd  ", 4)).toBe("abcd");
    expect(searchableQuery("a", 1)).toBe("a");
  });
});
