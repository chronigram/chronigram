import { UserRound } from "lucide-react";
import { Link, useLocation } from "react-router";

import { useSession } from "@/frontend/api/auth";
import { useUser } from "@/frontend/api/users/query/useUser";
import { matchesPath } from "@/frontend/lib/path";
import { cn } from "@/frontend/lib/utils";

import { hiddenPaths, leadingItems, settingsItem } from "./constants";

export function BottomNavigation() {
  const { data: session } = useSession();
  const { pathname } = useLocation();

  if (!session || hiddenPaths.some(path => matchesPath(pathname, path))) {
    return null;
  }

  return <AuthenticatedBottomNavigation />;
}

function AuthenticatedBottomNavigation() {
  const { data: user } = useUser();
  const { pathname } = useLocation();
  const profilePath = user?.username ? `/u/${user.username}` : "/accounts/edit";

  const items = [
    ...leadingItems.map(item => ({ ...item, active: item.matches(pathname) })),
    {
      label: "Profile",
      to: profilePath,
      icon: UserRound,
      active: matchesPath(pathname, "/u")
    },
    { ...settingsItem, active: settingsItem.matches(pathname) }
  ];

  return (
    <nav
      aria-label="Primary navigation"
      className="fixed inset-x-0 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-50 mx-auto w-[calc(100%-2.5rem)] max-w-xs"
    >
      <div className="relative overflow-hidden rounded-[1.4rem] border border-white/60 bg-white/55 p-1 shadow-[0_18px_45px_-16px_rgb(15_23_42/0.45),inset_0_1px_0_rgb(255_255_255/0.85)] backdrop-blur-2xl backdrop-saturate-150 dark:border-white/15 dark:bg-zinc-950/55 dark:shadow-[0_18px_45px_-16px_rgb(0_0_0/0.9),inset_0_1px_0_rgb(255_255_255/0.12)]">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -left-8 -top-10 h-24 w-40 rounded-full bg-primary/20 blur-2xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-12 -right-6 h-24 w-36 rounded-full bg-violet-400/20 blur-2xl"
        />

        <div className="relative grid grid-cols-5 gap-1">
          {items.map(({ label, to, icon: Icon, active }) => (
            <Link
              key={label}
              to={to}
              aria-current={active ? "page" : undefined}
              className={cn(
                "group relative flex min-h-12 flex-col items-center justify-center rounded-[1.1rem] px-1 py-1.5 text-[0.625rem] font-medium transition-all duration-300 ease-out",
                "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
                active
                  ? "bg-white/70 text-primary shadow-[0_8px_24px_-12px_rgb(37_99_235/0.65),inset_0_1px_0_rgb(255_255_255/0.9)] dark:bg-white/10 dark:text-blue-300"
                  : "text-muted-foreground hover:bg-white/40 hover:text-foreground dark:hover:bg-white/5"
              )}
            >
              <Icon
                aria-hidden="true"
                strokeWidth={active ? 2.4 : 1.9}
                className={cn(
                  "size-4.5 transition-transform duration-300 group-hover:-translate-y-0.5",
                  active && "drop-shadow-[0_2px_5px_rgb(37_99_235/0.3)]"
                )}
              />
              <span>{label}</span>
            </Link>
          ))}
        </div>
      </div>
    </nav>
  );
}
