import { Home, PlusCircle, Search, Settings } from "lucide-react";

import { matchesPath } from "@/frontend/lib/path";

export const hiddenPaths = ["/sign-in", "/setup", "/p", "/accept-invite"];

export const leadingItems = [
  {
    label: "Home",
    to: "/" as const,
    icon: Home,
    matches: (pathname: string) => matchesPath(pathname, "/")
  },
  {
    label: "Search",
    to: "/search" as const,
    icon: Search,
    matches: (pathname: string) => matchesPath(pathname, "/search")
  },
  {
    label: "Create",
    to: "/create" as const,
    icon: PlusCircle,
    matches: (pathname: string) => matchesPath(pathname, "/create")
  }
];

export const settingsItem = {
  label: "Settings",
  to: "/settings" as const,
  icon: Settings,
  matches: (pathname: string) => matchesPath(pathname, "/settings")
};
