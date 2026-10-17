import {
  KeyRound,
  MoreVertical,
  ShieldCheck,
  Trash2,
  User
} from "lucide-react";

import type { MemberRole } from "@/backend/modules/members/model";
import { Button } from "@/frontend/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger
} from "@/frontend/components/ui/dropdown-menu";

type MemberMenuProps = {
  name: string;
  role: MemberRole;
  isSelf: boolean;
  disabled: boolean;
  onRoleChange: (role: MemberRole) => void;
  onResetPassword: () => void;
  onRemove: () => void;
};

export function MemberMenu({
  name,
  role,
  isSelf,
  disabled,
  onRoleChange,
  onResetPassword,
  onRemove
}: MemberMenuProps) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label={`Actions for ${name}`}
          className="text-muted-foreground opacity-60 group-hover/row:opacity-100 hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100 transition-opacity"
        >
          <MoreVertical className="size-3.5" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {role === "admin" ? (
          <DropdownMenuItem
            disabled={disabled}
            onSelect={() => onRoleChange("user")}
          >
            Make member
            <DropdownMenuShortcut>
              <User aria-hidden="true" />
            </DropdownMenuShortcut>
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem
            disabled={disabled}
            onSelect={() => onRoleChange("admin")}
          >
            Make admin
            <DropdownMenuShortcut>
              <ShieldCheck aria-hidden="true" />
            </DropdownMenuShortcut>
          </DropdownMenuItem>
        )}
        <DropdownMenuItem disabled={disabled} onSelect={onResetPassword}>
          Reset password
          <DropdownMenuShortcut>
            <KeyRound aria-hidden="true" />
          </DropdownMenuShortcut>
        </DropdownMenuItem>
        {!isSelf && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              variant="destructive"
              disabled={disabled}
              onSelect={onRemove}
            >
              Remove
              <DropdownMenuShortcut>
                <Trash2 aria-hidden="true" />
              </DropdownMenuShortcut>
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
