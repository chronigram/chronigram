import type { ReactNode } from "react";

import { cn } from "cn";

type UsageBarProps = {
  label: string;
  value: ReactNode;
  percent: number;
  dangerAt: number;
  detail?: ReactNode;
};

export function UsageBar({
  label,
  value,
  percent,
  dangerAt,
  detail
}: UsageBarProps) {
  const width = Math.min(
    100,
    Math.max(0, Number.isFinite(percent) ? percent : 0)
  );
  const danger = width >= dangerAt;

  return (
    <div className="flex flex-col gap-2 px-4 py-[13px]">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-sm font-medium">{label}</span>
        <span className="text-[13px] whitespace-nowrap text-muted-foreground tabular-nums">
          {value}
        </span>
      </div>
      <div
        role="img"
        aria-label={`${label} usage ${Math.round(width)} percent`}
        className="h-[5px] w-full overflow-hidden rounded-full bg-border"
      >
        <div
          className={cn(
            "h-full rounded-full transition-[width] duration-300",
            danger ? "bg-destructive" : "bg-primary"
          )}
          style={{ width: `${width}%` }}
        />
      </div>
      {detail != null && (
        <div className="flex flex-wrap gap-x-3.5 gap-y-1 text-xs text-muted-foreground tabular-nums">
          {detail}
        </div>
      )}
    </div>
  );
}
