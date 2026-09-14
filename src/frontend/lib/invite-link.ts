export function inviteLink(token: string): string {
  return `${window.location.origin}/accept-invite?token=${encodeURIComponent(
    token
  )}`;
}
