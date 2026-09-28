import { useState } from "react";

import { cn } from "cn";
import { SmilePlus } from "lucide-react";

import type {
  ReactionSummary,
  TargetType
} from "@/backend/modules/reactions/model";
import { useToggleReaction } from "@/frontend/api/reactions/mutation/useToggleReaction";
import { Button } from "@/frontend/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger
} from "@/frontend/components/ui/popover";
import { REACTION_EMOJIS, type ReactionEmoji } from "@/shared/reactions";

export function ReactionPicker({
  targetType,
  targetId,
  reactions,
  size = "default",
  disabled = false
}: {
  targetType: TargetType;
  targetId: string;
  reactions: ReactionSummary[];
  size?: "sm" | "default";
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const toggle = useToggleReaction();

  const handleSelect = (emoji: ReactionEmoji) => {
    const summary = reactions.find(r => r.emoji === emoji);
    const hasReacted = Boolean(summary?.reactedByViewer);
    toggle.mutate({
      targetType,
      targetId,
      emoji,
      on: !hasReacted
    });
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          disabled={disabled || toggle.isPending}
          className={cn(
            "text-muted-foreground hover:text-foreground",
            size === "sm" ? "size-6 p-0" : "size-7 p-0"
          )}
          aria-label="Add reaction"
        >
          <SmilePlus className={size === "sm" ? "size-3.5" : "size-4"} />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        side="top"
        sideOffset={6}
        className="w-auto p-1.5 shadow-md"
      >
        <div className="flex items-center gap-1">
          {REACTION_EMOJIS.map(emoji => {
            const summary = reactions.find(r => r.emoji === emoji);
            const hasReacted = Boolean(summary?.reactedByViewer);
            return (
              <button
                key={emoji}
                type="button"
                onClick={() => handleSelect(emoji)}
                className={cn(
                  "flex size-8 cursor-pointer items-center justify-center rounded-md text-base transition-transform hover:scale-125 hover:bg-muted active:scale-95",
                  hasReacted && "bg-accent/80 ring-1 ring-ring/30"
                )}
                aria-label={
                  hasReacted ? `Remove ${emoji}` : `React with ${emoji}`
                }
              >
                {emoji}
              </button>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
}
