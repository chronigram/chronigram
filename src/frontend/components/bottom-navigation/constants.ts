import { Home, PlusCircle, Search, Settings, UserRound } from "lucide-react";

import { matchesPath } from "@/frontend/lib/path";

export const hiddenPaths = [
  "/sign-in",
  "/setup",
  "/p",
  "/accept-invite",
  "/immersive"
];

export const navItems = [
  {
    label: "Home",
    to: "/",
    icon: Home,
    matches: (p: string) => matchesPath(p, "/")
  },
  {
    label: "Search",
    to: "/search",
    icon: Search,
    matches: (p: string) => matchesPath(p, "/search")
  },
  {
    label: "Create",
    to: "/create",
    icon: PlusCircle,
    matches: (p: string) => matchesPath(p, "/create")
  },
  // Profile has no static `to`: it targets the signed-in user's page and is resolved in BottomNavigation
  {
    label: "Profile",
    icon: UserRound,
    matches: (p: string) => matchesPath(p, "/u")
  },
  {
    label: "Settings",
    to: "/settings",
    icon: Settings,
    matches: (p: string) => matchesPath(p, "/settings")
  }
];
