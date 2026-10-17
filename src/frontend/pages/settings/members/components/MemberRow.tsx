import { ChevronRight } from "lucide-react";
import { Link } from "react-router";

import type { Member, MemberRole } from "@/backend/modules/members/model";

import { MemberMenu } from "./MemberMenu";

type MemberRowProps = {
  member: Member;
  isSelf: boolean;
  busy: boolean;
  onRoleChange: (role: MemberRole) => void;
  onResetPassword: () => void;
  onRemove: () => void;
};

export function MemberRow({
  member,
  isSelf,
  busy,
  onRoleChange,
  onResetPassword,
  onRemove
}: MemberRowProps) {
  const nameContent = (
    <p className="truncate text-sm font-medium">
      {member.username ? (
        <Link
          to={`/u/${member.username}`}
          className="hover:underline underline-offset-2"
        >
          {member.name}
        </Link>
      ) : (
        <span>{member.name}</span>
      )}
      {isSelf ? " (you)" : ""}
    </p>
  );

  const emailContent = (
    <p className="truncate text-xs text-muted-foreground">{member.email}</p>
  );

  if (member.isBootstrap) {
    return (
      <div className="flex items-center gap-3 px-4 py-3">
        <div className="flex min-w-0 flex-1 flex-col gap-px">
          {nameContent}
          {emailContent}
        </div>
      </div>
    );
  }

  if (member.status === "pending") {
    return (
      <Link
        to="../invites"
        aria-label={`Finish ${member.name}'s invite on the Invites page`}
        className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/45"
      >
        <div className="flex min-w-0 flex-1 flex-col gap-px">
          {nameContent}
          {emailContent}
        </div>
        <span className="shrink-0 whitespace-nowrap text-xs text-muted-foreground">
          Waiting to join
        </span>
        <ChevronRight
          aria-hidden="true"
          className="size-4 shrink-0 text-muted-foreground/70"
        />
      </Link>
    );
  }

  const meta =
    member.status === "reset_pending"
      ? "Password reset pending"
      : member.role === "admin"
        ? "Admin"
        : "Member";

  return (
    <div className="group/row flex items-center gap-3 px-4 py-3">
      <div className="flex min-w-0 flex-1 flex-col gap-px">
        {nameContent}
        {emailContent}
      </div>
      <span className="shrink-0 whitespace-nowrap text-xs text-muted-foreground">
        {meta}
      </span>
      <MemberMenu
        name={member.name}
        role={member.role}
        isSelf={isSelf}
        disabled={busy}
        onRoleChange={onRoleChange}
        onResetPassword={onResetPassword}
        onRemove={onRemove}
      />
    </div>
  );
}
