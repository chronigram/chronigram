import { describe, expect, test } from "bun:test";

import { navItems } from "./constants";

describe("bottom navigation items", () => {
  const activeMatrix = [
    { path: "/", expected: "Home" },
    { path: "/search", expected: "Search" },
    { path: "/create", expected: "Create" },
    { path: "/u/alice", expected: "Profile" },
    { path: "/settings", expected: "Settings" },
    { path: "/settings/admin/members", expected: "Settings" },
    { path: "/settings/admin/invites", expected: "Settings" },
    { path: "/settings/account/edit", expected: "Settings" }
  ];

  for (const { path, expected } of activeMatrix) {
    test(`${path} lights exactly ${expected}`, () => {
      const matched = navItems.filter(item => item.matches(path));
      expect(matched.map(item => item.label)).toEqual([expected]);
    });
  }
});
