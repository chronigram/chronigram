import { Home, Search, Settings } from "lucide-react";

export const hiddenPaths = ["/sign-in", "/setup"];

export const leadingItems = [
  {
    label: "Home",
    to: "/" as const,
    icon: Home,
    matches: (pathname: string) => pathname === "/"
  },
  {
    label: "Search",
    to: "/search" as const,
    icon: Search,
    matches: (pathname: string) => pathname.startsWith("/search")
  }
];

export const settingsItem = {
  label: "Settings",
  to: "/settings" as const,
  icon: Settings,
  matches: (pathname: string) => pathname.startsWith("/settings")
};
