import { cn } from "cn";

import type {
  ReactionSummary,
  TargetType
} from "@/backend/modules/reactions/model";
import { useToggleReaction } from "@/frontend/api/reactions/mutation/useToggleReaction";

import { ReactionPicker } from "./ReactionPicker";
import { ReactionUsers } from "./ReactionUsers";

export function ReactionChips({
  targetType,
  targetId,
  reactions,
  size = "default",
  showUsers = false,
  className
}: {
  targetType: TargetType;
  targetId: string;
  reactions: ReactionSummary[];
  size?: "sm" | "default";
  showUsers?: boolean;
  className?: string;
}) {
  const toggle = useToggleReaction();
  const totalCount = reactions.reduce((sum, r) => sum + r.count, 0);

  return (
    <div className={cn("flex flex-wrap items-center gap-1.5", className)}>
      {reactions.map(r => (
        <button
          key={r.emoji}
          type="button"
          disabled={toggle.isPending}
          onClick={() =>
            toggle.mutate({
              targetType,
              targetId,
              emoji: r.emoji,
              on: !r.reactedByViewer
            })
          }
          className={cn(
            "inline-flex cursor-pointer items-center gap-1 rounded-full border transition-colors select-none",
            size === "sm"
              ? "h-6 px-2 text-xs"
              : "h-7 px-2.5 text-xs font-medium",
            r.reactedByViewer
              ? "border-primary/40 bg-primary/10 text-primary hover:bg-primary/20"
              : "border-border bg-background text-muted-foreground hover:bg-muted/80 hover:text-foreground",
            toggle.isPending && "pointer-events-none opacity-60"
          )}
          aria-label={`${r.count} reaction${r.count === 1 ? "" : "s"} with ${r.emoji}`}
          aria-pressed={r.reactedByViewer}
        >
          <span className={size === "sm" ? "text-xs" : "text-sm"}>
            {r.emoji}
          </span>
          <span>{r.count}</span>
        </button>
      ))}

      <ReactionPicker
        targetType={targetType}
        targetId={targetId}
        reactions={reactions}
        size={size}
        disabled={toggle.isPending}
      />

      {showUsers && totalCount > 0 && (
        <ReactionUsers
          targetType={targetType}
          targetId={targetId}
          totalCount={totalCount}
        />
      )}
    </div>
  );
}
