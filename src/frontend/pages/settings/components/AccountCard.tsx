import { ChevronRight, UserRound } from "lucide-react";
import { Link } from "react-router";

import { useUser } from "@/frontend/api/users/query/useUser";
import { Card } from "@/frontend/components/ui/card";

export function AccountCard() {
  const { data: user } = useUser();

  return (
    <Card className="gap-0! py-0! overflow-hidden">
      <Link
        to="account/edit"
        className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/45"
      >
        <UserRound
          aria-hidden="true"
          className="size-5 shrink-0 text-primary"
        />
        <span className="flex-1 min-w-0 text-sm font-medium">Account</span>
        {user?.username && (
          <span className="text-xs text-muted-foreground whitespace-nowrap">
            @{user.username}
          </span>
        )}
        <ChevronRight
          aria-hidden="true"
          className="size-4 shrink-0 text-muted-foreground/70"
        />
      </Link>
    </Card>
  );
}
