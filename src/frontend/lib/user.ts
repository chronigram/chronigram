export function isOwnProfile(
  sessionUserId: string | null | undefined,
  profileUserId: string | null | undefined
): boolean {
  return Boolean(sessionUserId && sessionUserId === profileUserId);
}
