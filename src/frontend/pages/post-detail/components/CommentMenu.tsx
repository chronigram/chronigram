import { cn } from "cn";
import { Copy, MoreVertical, Reply, Trash2 } from "lucide-react";

import { Button } from "@/frontend/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuShortcut,
  DropdownMenuTrigger
} from "@/frontend/components/ui/dropdown-menu";
import { copyToClipboard } from "@/frontend/lib/clipboard";

type CommentMenuProps = {
  body: string;
  canDelete: boolean;
  onReply: () => void;
  onDelete: () => void;
  className?: string;
};

export function CommentMenu({
  body,
  canDelete,
  onReply,
  onDelete,
  className
}: CommentMenuProps) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label="Comment actions"
          className={cn(
            "-mt-0.5 text-muted-foreground pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100 pointer-fine:focus-visible:opacity-100 pointer-fine:data-[state=open]:opacity-100",
            className
          )}
        >
          <MoreVertical className="size-3.5" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem
          disabled={!body.trim()}
          onSelect={() => void copyToClipboard(body)}
        >
          Copy text
          <DropdownMenuShortcut>
            <Copy aria-hidden="true" />
          </DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={onReply}>
          Reply
          <DropdownMenuShortcut>
            <Reply aria-hidden="true" />
          </DropdownMenuShortcut>
        </DropdownMenuItem>
        {canDelete && (
          <DropdownMenuItem variant="destructive" onSelect={onDelete}>
            Delete
            <DropdownMenuShortcut>
              <Trash2 aria-hidden="true" />
            </DropdownMenuShortcut>
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
