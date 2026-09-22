import { afterAll, describe, expect, test } from "bun:test";
import { inArray } from "drizzle-orm";

import { profiles, user } from "@/backend/db/schema";
import { db } from "@/backend/lib/db";
import { normalizedEmailSchema } from "@/shared/users";

import { rankUser, searchUsers } from "./service";

const createdUserIds = new Set<string>();

function createSearchTestUser(opts: {
  name: string;
  username: string | null;
  bio?: string | null;
  mustChangeCredentials?: boolean;
}): string {
  const id = crypto.randomUUID();
  createdUserIds.add(id);
  const email = normalizedEmailSchema.parse(
    `search-${id.slice(0, 8)}@example.test`
  );

  db.insert(user)
    .values({
      id,
      name: opts.name,
      email,
      emailVerified: false,
      mustChangeCredentials: opts.mustChangeCredentials ?? false,
      hasUserSetCredentials: false,
      createdAt: new Date(),
      updatedAt: new Date()
    })
    .run();

  db.insert(profiles)
    .values({
      userId: id,
      username: opts.username,
      bio: opts.bio ?? null
    })
    .run();

  return id;
}

afterAll(() => {
  if (createdUserIds.size > 0) {
    const ids = Array.from(createdUserIds);
    db.delete(user).where(inArray(user.id, ids)).run();
    createdUserIds.clear();
  }
});

describe("rankUser pure tier function", () => {
  test("exact handle is tier 0, even with @ prefix and case insensitive", () => {
    expect(rankUser("alice", "Alice Cooper", "alice")).toBe(0);
    expect(rankUser("@alice", "Alice Cooper", "alice")).toBe(0);
    expect(rankUser("@ALICE", "Alice Cooper", "alice")).toBe(0);
    expect(rankUser("alice", "Alice Cooper", "ALICE")).toBe(0);
  });

  test("handle prefix is tier 1", () => {
    expect(rankUser("ali", "Bob", "alice")).toBe(1);
    expect(rankUser("@ali", "Bob", "alice")).toBe(1);
  });

  test("handle contains is tier 2", () => {
    expect(rankUser("lic", "Bob", "alice")).toBe(2);
    expect(rankUser("@lic", "Bob", "alice")).toBe(2);
  });

  test("exact name is tier 3", () => {
    expect(rankUser("Alice Cooper", "Alice Cooper", "cooper")).toBe(3);
    expect(rankUser("alice cooper", "Alice Cooper", "cooper")).toBe(3);
  });

  test("name prefix is tier 4", () => {
    expect(rankUser("Ali", "Alice Cooper", "cooper")).toBe(4);
  });

  test("name contains is tier 5", () => {
    expect(rankUser("Coop", "Alice Cooper", "other")).toBe(5);
  });

  test("ranking precedence: handle prefix (1) outranks name prefix (4)", () => {
    const handlePrefixTier = rankUser("ali", "Someone", "alice");
    const namePrefixTier = rankUser("ali", "Alice", "someone");
    expect(handlePrefixTier).toBe(1);
    expect(namePrefixTier).toBe(4);
    expect(handlePrefixTier).toBeLessThan(namePrefixTier);
  });

  test("ranking precedence: handle contains (2) outranks exact name (3)", () => {
    const handleContainsTier = rankUser("ali", "Someone", "walice");
    const exactNameTier = rankUser("ali", "Ali", "someone");
    expect(handleContainsTier).toBe(2);
    expect(exactNameTier).toBe(3);
    expect(handleContainsTier).toBeLessThan(exactNameTier);
  });

  test("returns 6 when no match", () => {
    expect(rankUser("xyz", "Alice", "bob")).toBe(6);
  });
});

describe("searchUsers service", () => {
  test("matches Unicode names and handles case-insensitively (e.g. JOSÉ matches José)", () => {
    const uid = crypto.randomUUID().replaceAll("-", "").slice(0, 6);
    const userJose = createSearchTestUser({
      name: `José Martinez ${uid}`,
      username: `jose_${uid}`
    });

    const resUpper = searchUsers("JOSÉ");
    expect(resUpper.items.some(u => u.id === userJose)).toBe(true);

    const resLower = searchUsers("josé");
    expect(resLower.items.some(u => u.id === userJose)).toBe(true);
  });

  test("empty query returns the directory, excluding pending members without username", () => {
    const uidPrefix = crypto.randomUUID().replaceAll("-", "").slice(0, 6);
    const activeUser = createSearchTestUser({
      name: `Active Member ${uidPrefix}`,
      username: `act_${uidPrefix}`
    });
    const resetPendingUser = createSearchTestUser({
      name: `Reset Pending Member ${uidPrefix}`,
      username: `res_${uidPrefix}`,
      mustChangeCredentials: true
    });
    const pendingNoUsernameUser = createSearchTestUser({
      name: `Pending No Username ${uidPrefix}`,
      username: null,
      mustChangeCredentials: true
    });

    const result = searchUsers("");
    const ids = result.items.map(u => u.id);

    // Bootstrap admin is present
    expect(result.items.some(u => u.username === "admin")).toBe(true);
    // Active and reset-pending users are present
    expect(ids).toContain(activeUser);
    expect(ids).toContain(resetPendingUser);
    // Pending without username is excluded
    expect(ids).not.toContain(pendingNoUsernameUser);
  });

  test("matches by name substring and returns bio", () => {
    const uid = crypto.randomUUID().replaceAll("-", "").slice(0, 6);
    const searchName = `UniqueZebra${uid}`;
    const bio = "I love wildlife photography";
    const user1 = createSearchTestUser({
      name: `Dr. ${searchName} Explorer`,
      username: `zebra_${uid}`,
      bio
    });

    const result = searchUsers(searchName);
    expect(result.items.length).toBeGreaterThanOrEqual(1);
    const found = result.items.find(u => u.id === user1);
    expect(found).toBeDefined();
    expect(found?.bio).toBe(bio);
    expect(found?.username).toBe(`zebra_${uid}`);
  });

  test("matches by username substring case-insensitively and with @ prefix", () => {
    const uid = crypto.randomUUID().replaceAll("-", "").slice(0, 6);
    const handle = `koala_${uid}`;
    const user1 = createSearchTestUser({
      name: "Koala Bear",
      username: handle
    });

    // Query with uppercase
    const resUpper = searchUsers(handle.toUpperCase());
    expect(resUpper.items.some(u => u.id === user1)).toBe(true);

    // Query with @
    const resAt = searchUsers(`@${handle}`);
    expect(resAt.items.some(u => u.id === user1)).toBe(true);
  });

  test("special characters % and _ are matched literally in queries", () => {
    const uid = crypto.randomUUID().replaceAll("-", "").slice(0, 6);
    const exact100 = createSearchTestUser({
      name: `User 100% Real ${uid}`,
      username: `real100_${uid}`
    });
    const fake100 = createSearchTestUser({
      name: `User 1000 Real ${uid}`,
      username: `real1000_${uid}`
    });

    const resPercent = searchUsers("100%");
    const percentIds = resPercent.items.map(u => u.id);
    expect(percentIds).toContain(exact100);
    expect(percentIds).not.toContain(fake100);

    const userUnderscore = createSearchTestUser({
      name: "Underscore Guy",
      username: `u_${uid}`
    });
    const userLetter = createSearchTestUser({
      name: "Letter Guy",
      username: `ux${uid}`
    });

    const resUnderscore = searchUsers(`u_${uid}`);
    const underscoreIds = resUnderscore.items.map(u => u.id);
    expect(underscoreIds).toContain(userUnderscore);
    expect(underscoreIds).not.toContain(userLetter);
  });

  test("ranks results by tiers and breaks ties alphabetically by name", () => {
    const term = `tier${crypto.randomUUID().replaceAll("-", "").slice(0, 6)}`;
    // Tier 0: exact handle
    const t0 = createSearchTestUser({
      name: "Zoe Handle",
      username: term
    });
    // Tier 1: handle prefix
    const t1 = createSearchTestUser({
      name: "Yasmine Prefix",
      username: `${term}more`
    });
    // Tier 3: exact name
    const t3 = createSearchTestUser({
      name: term,
      username: `diff_${term}`
    });
    // Tie test for Tier 1: two users with handle prefix
    const t1TieA = createSearchTestUser({
      name: "Adam Alpha",
      username: `${term}tie1`
    });
    const t1TieB = createSearchTestUser({
      name: "Brian Beta",
      username: `${term}tie2`
    });

    const result = searchUsers(term);
    const ids = result.items.map(u => u.id);

    // Exact handle (t0) must be first
    expect(ids.indexOf(t0)).toBe(0);

    // Then handle prefixes (t1, t1TieA, t1TieB), sorted by name: Adam Alpha < Brian Beta < Yasmine Prefix
    expect(ids.indexOf(t1TieA)).toBeLessThan(ids.indexOf(t1TieB));
    expect(ids.indexOf(t1TieB)).toBeLessThan(ids.indexOf(t1));

    // Handle prefix must outrank exact name (t3)
    expect(ids.indexOf(t1)).toBeLessThan(ids.indexOf(t3));
  });

  test("does not exclude the current user or any member who matches", () => {
    const uid = crypto.randomUUID().replaceAll("-", "").slice(0, 6);
    const selfUser = createSearchTestUser({
      name: `Self User ${uid}`,
      username: `self_${uid}`
    });

    const result = searchUsers(`self_${uid}`);
    expect(result.items.some(u => u.id === selfUser)).toBe(true);
  });
});
