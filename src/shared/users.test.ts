import { describe, expect, test } from "bun:test";

import {
  normalizeUsername,
  normalizedEmailSchema,
  SetupProfileBodySchema,
  UpdateProfileBodySchema,
  usernameSchema
} from "./users";

describe("shared user schemas", () => {
  test("normalize and validate assignable usernames and emails", () => {
    expect(usernameSchema.parse("  Jane_Doe  ")).toBe("jane_doe");
    expect(normalizedEmailSchema.parse("  Jane@Example.TEST  ")).toBe(
      "jane@example.test"
    );

    for (const username of ["ab", "1abc", "Jane Doe", "a".repeat(31)]) {
      expect(usernameSchema.safeParse(username).success).toBe(false);
    }
    expect(normalizedEmailSchema.safeParse("not-an-email").success).toBe(false);
  });

  test("lookup normalization does not impose assignment rules", () => {
    expect(normalizeUsername(" NOT A VALID HANDLE ")).toBe(
      "not a valid handle"
    );
  });

  test("reserved usernames remain valid at the static schema layer", () => {
    expect(usernameSchema.parse(" ADMIN ")).toBe("admin");
  });

  test("setup is strict and preserves optional bio", () => {
    const required = {
      name: "Jane Doe",
      email: "jane@example.test",
      username: "jane_doe"
    };
    expect(SetupProfileBodySchema.parse(required)).toEqual(required);
    expect(
      SetupProfileBodySchema.safeParse({ ...required, unknown: true }).success
    ).toBe(false);
    expect(
      SetupProfileBodySchema.safeParse({ ...required, bio: null }).success
    ).toBe(false);
  });

  test("update distinguishes omitted fields, null removal, and invalid nulls", () => {
    expect(UpdateProfileBodySchema.parse({})).toEqual({});
    expect(
      UpdateProfileBodySchema.parse({ bio: null, avatarMediaId: null })
    ).toEqual({ bio: null, avatarMediaId: null });
    expect(UpdateProfileBodySchema.safeParse({ name: null }).success).toBe(
      false
    );
    expect(UpdateProfileBodySchema.safeParse({ extra: "no" }).success).toBe(
      false
    );
  });

  test("enforces shared name and bio limits", () => {
    expect(
      SetupProfileBodySchema.safeParse({
        name: "x",
        email: "jane@example.test",
        username: "jane"
      }).success
    ).toBe(false);
    expect(
      UpdateProfileBodySchema.safeParse({ bio: "x".repeat(501) }).success
    ).toBe(false);
  });
});
