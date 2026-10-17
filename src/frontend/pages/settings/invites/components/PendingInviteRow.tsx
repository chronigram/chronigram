import type { PendingInvite } from "@/backend/modules/invites/model";

import { InviteMenu } from "./InviteMenu";

function metaFor(mode: "link" | "password", expiresAt?: string) {
  if (mode === "password") return "Temp password";
  if (!expiresAt) return "No active link";
  if (new Date(expiresAt).getTime() <= Date.now()) return "Link expired";
  return `Expires ${new Date(expiresAt).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric"
  })}`;
}

type PendingInviteRowProps = {
  invite: PendingInvite;
  busy: boolean;
  onResend: () => void;
  onRemove: () => void;
};

export function PendingInviteRow({
  invite,
  busy,
  onResend,
  onRemove
}: PendingInviteRowProps) {
  const meta = metaFor(invite.mode, invite.expiresAt);

  return (
    <div className="group/row flex items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/45">
      <div className="flex min-w-0 flex-1 flex-col gap-px">
        <p className="truncate text-sm font-medium">{invite.name}</p>
        <p className="truncate text-xs text-muted-foreground">{invite.email}</p>
      </div>
      <span className="shrink-0 whitespace-nowrap text-xs text-muted-foreground">
        {meta}
      </span>
      <InviteMenu
        name={invite.name}
        mode={invite.mode}
        disabled={busy}
        onResend={onResend}
        onRemove={onRemove}
      />
    </div>
  );
}
