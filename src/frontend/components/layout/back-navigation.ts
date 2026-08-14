import type { NavigateFunction, To } from "react-router";

type BackNavigationOptions = {
  navigate: NavigateFunction;
  historyState: unknown;
  backFallback?: To;
  onBack?: () => void;
};

export function hasInAppHistory(historyState: unknown) {
  if (typeof historyState !== "object" || historyState === null) return false;

  const index = (historyState as { idx?: unknown }).idx;
  return typeof index === "number" && Number.isInteger(index) && index > 0;
}

export function executeBackNavigation({
  navigate,
  historyState,
  backFallback,
  onBack
}: BackNavigationOptions) {
  onBack?.();

  if (hasInAppHistory(historyState)) {
    navigate(-1);
    return;
  }

  navigate(backFallback ?? "/", { replace: true });
}
