export type SetupGateUser = { mustChangeCredentials?: boolean | null };

export const SETUP_PATH = "/setup";

export function shouldForceSetup(
  pathname: string,
  user: SetupGateUser | null | undefined
): boolean {
  if (!user?.mustChangeCredentials) return false;
  return pathname !== SETUP_PATH;
}
