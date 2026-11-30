import { ChevronRight, Server, UserPlus, Users } from "lucide-react";
import { Link } from "react-router";

import { usePendingInvites } from "@/frontend/api/invites/query/usePendingInvites";
import { useMembers } from "@/frontend/api/members/query/useMembers";
import { Card } from "@/frontend/components/ui/card";

export function CommunityCard() {
  const members = useMembers();
  const pending = usePendingInvites();

  const membersTotal = members.data?.total;
  const invitesTotal = pending.data?.total;

  return (
    <Card className="gap-0! py-0! overflow-hidden divide-y divide-border">
      <Link
        to="admin/members"
        className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/45"
      >
        <Users aria-hidden="true" className="size-5 shrink-0 text-primary" />
        <span className="flex-1 min-w-0 text-sm font-medium">Members</span>
        {typeof membersTotal === "number" && (
          <span className="text-xs text-muted-foreground whitespace-nowrap">
            {membersTotal} members
          </span>
        )}
        <ChevronRight
          aria-hidden="true"
          className="size-4 shrink-0 text-muted-foreground/70"
        />
      </Link>
      <Link
        to="admin/invites"
        className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/45"
      >
        <UserPlus aria-hidden="true" className="size-5 shrink-0 text-primary" />
        <span className="flex-1 min-w-0 text-sm font-medium">Invites</span>
        {typeof invitesTotal === "number" && (
          <span className="text-xs text-muted-foreground whitespace-nowrap">
            {invitesTotal} pending
          </span>
        )}
        <ChevronRight
          aria-hidden="true"
          className="size-4 shrink-0 text-muted-foreground/70"
        />
      </Link>
      <Link
        to="admin/system"
        className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/45"
      >
        <Server aria-hidden="true" className="size-5 shrink-0 text-primary" />
        <span className="flex-1 min-w-0 text-sm font-medium">System</span>
        <ChevronRight
          aria-hidden="true"
          className="size-4 shrink-0 text-muted-foreground/70"
        />
      </Link>
    </Card>
  );
}
