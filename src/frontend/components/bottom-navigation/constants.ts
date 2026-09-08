import { Home, PlusCircle, Search, Settings } from "lucide-react";

export const hiddenPaths = ["/sign-in", "/setup", "/p"];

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
  },
  {
    label: "Create",
    to: "/create" as const,
    icon: PlusCircle,
    matches: (pathname: string) => pathname.startsWith("/create")
  }
];

export const settingsItem = {
  label: "Settings",
  to: "/settings" as const,
  icon: Settings,
  matches: (pathname: string) => pathname.startsWith("/settings")
};
