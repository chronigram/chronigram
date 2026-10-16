import { asc, eq, isNotNull } from "drizzle-orm";

import { media, profiles, user } from "@/backend/db/schema";
import { db } from "@/backend/lib/db";
import { paginated, type Paginated } from "@/backend/lib/responses";
import { toMediaView } from "@/backend/modules/media/service";
import type { PublicUser } from "@/backend/modules/users/model";

export function rankUser(
  q: string,
  name: string,
  username: string | null
): number {
  const cleanQ = q.trim().replace(/^@/, "").toLowerCase();
  if (cleanQ === "") return 0;

  const u = (username ?? "").toLowerCase();
  const n = name.toLowerCase();

  // 0. exact handle (cleanQ === username)
  if (u === cleanQ) return 0;
  // 1. handle prefix
  if (u.startsWith(cleanQ)) return 1;
  // 2. handle contains
  if (u.includes(cleanQ)) return 2;
  // 3. exact name
  if (n === cleanQ) return 3;
  // 4. name prefix
  if (n.startsWith(cleanQ)) return 4;
  // 5. name contains
  if (n.includes(cleanQ)) return 5;

  return 6;
}

type SearchUserRow = {
  user: typeof user.$inferSelect;
  profile: typeof profiles.$inferSelect | null;
  media: typeof media.$inferSelect | null;
};

function toPublicUser(row: SearchUserRow): PublicUser {
  return {
    id: row.user.id,
    name: row.user.name,
    username: row.profile?.username ?? null,
    bio: row.profile?.bio ?? null,
    avatar: row.media?.id ? toMediaView(row.media) : null,
    createdAt: row.user.createdAt.toISOString()
  };
}

export function searchUsers(q: string = ""): Paginated<PublicUser> {
  const trimmed = q.trim();
  const queryText = trimmed.replace(/^@/, "");

  const rows = db
    .select({
      user,
      profile: profiles,
      media
    })
    .from(user)
    .leftJoin(profiles, eq(profiles.userId, user.id))
    .leftJoin(media, eq(media.id, profiles.avatarMediaId))
    .where(isNotNull(profiles.username))
    .orderBy(asc(user.name), asc(profiles.username))
    .all();

  if (queryText === "") {
    const items = rows.map(toPublicUser);
    return paginated(items, { total: items.length });
  }

  const ranked = rows
    .map(row => ({
      row,
      tier: rankUser(queryText, row.user.name, row.profile?.username ?? null)
    }))
    .filter(item => item.tier <= 5);

  ranked.sort((a, b) => {
    if (a.tier !== b.tier) return a.tier - b.tier;
    const nameDiff = a.row.user.name.localeCompare(b.row.user.name);
    if (nameDiff !== 0) return nameDiff;
    return (a.row.profile?.username ?? "").localeCompare(
      b.row.profile?.username ?? ""
    );
  });

  const items = ranked.map(item => toPublicUser(item.row));
  return paginated(items, { total: items.length });
}
