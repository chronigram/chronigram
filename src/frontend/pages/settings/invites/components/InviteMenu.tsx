import { Link2, MoreVertical, Send, Trash2 } from "lucide-react";

import { Button } from "@/frontend/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger
} from "@/frontend/components/ui/dropdown-menu";

type InviteMenuProps = {
  name: string;
  mode: "link" | "password";
  disabled: boolean;
  onResend: () => void;
  onRemove: () => void;
};

export function InviteMenu({
  name,
  mode,
  disabled,
  onResend,
  onRemove
}: InviteMenuProps) {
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
        <DropdownMenuItem disabled={disabled} onSelect={onResend}>
          {mode === "link" ? "New link" : "Send link"}
          <DropdownMenuShortcut>
            {mode === "link" ? (
              <Link2 aria-hidden="true" />
            ) : (
              <Send aria-hidden="true" />
            )}
          </DropdownMenuShortcut>
        </DropdownMenuItem>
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
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
