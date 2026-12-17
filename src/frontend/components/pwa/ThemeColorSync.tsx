import { useEffect } from "react";

import { useTheme } from "next-themes";
import { useLocation } from "react-router";

export function resolveThemeColor(
  resolvedTheme: string | undefined,
  pathname: string
): "#000000" | "#ffffff" | null {
  if (
    resolvedTheme === "dark" ||
    pathname === "/immersive" ||
    pathname.startsWith("/immersive/")
  ) {
    return "#000000";
  }
  if (resolvedTheme === undefined) return null;
  return "#ffffff";
}

// Keeps <meta name="theme-color"> synced for browser chrome and standalone PWA status bars.
export function ThemeColorSync() {
  const { resolvedTheme } = useTheme();
  const { pathname } = useLocation();

  useEffect(() => {
    const color = resolveThemeColor(resolvedTheme, pathname);
    if (color) {
      document
        .querySelector('meta[name="theme-color"]')
        ?.setAttribute("content", color);
    }
  }, [resolvedTheme, pathname]);

  return null;
}
