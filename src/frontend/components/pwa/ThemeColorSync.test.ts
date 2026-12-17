import { describe, expect, test } from "bun:test";

import { resolveThemeColor } from "./ThemeColorSync";

describe("resolveThemeColor", () => {
  test("returns white in light mode", () => {
    expect(resolveThemeColor("light", "/")).toBe("#ffffff");
  });

  test("returns black in dark mode", () => {
    expect(resolveThemeColor("dark", "/")).toBe("#000000");
  });

  test("returns null when resolvedTheme is undefined on non-immersive routes", () => {
    expect(resolveThemeColor(undefined, "/")).toBeNull();
  });

  test("returns black on immersive routes in light mode", () => {
    expect(resolveThemeColor("light", "/immersive")).toBe("#000000");
    expect(resolveThemeColor("light", "/immersive/nested")).toBe("#000000");
  });

  test("returns black on immersive routes when resolvedTheme is undefined", () => {
    expect(resolveThemeColor(undefined, "/immersive")).toBe("#000000");
    expect(resolveThemeColor(undefined, "/immersive/nested")).toBe("#000000");
  });

  test("does not treat a prefix-only path as immersive", () => {
    expect(resolveThemeColor("light", "/immersive-other")).toBe("#ffffff");
  });
});
