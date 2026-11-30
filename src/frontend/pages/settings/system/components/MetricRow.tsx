import type { ReactNode } from "react";

import { cn } from "cn";

type MetricRowProps = {
  label: ReactNode;
  value: ReactNode;
  detail?: ReactNode;
  muted?: boolean;
  className?: string;
};

export function MetricRow({
  label,
  value,
  detail,
  muted = false,
  className
}: MetricRowProps) {
  return (
    <div
      className={cn(
        "flex min-h-11 items-center justify-between gap-3 px-4 py-3",
        className
      )}
    >
      <span className="shrink-0 text-sm">{label}</span>
      <div className="flex min-w-0 flex-col items-end gap-px text-right">
        <span
          className={cn(
            "max-w-full truncate text-sm font-medium tabular-nums",
            muted && "font-normal text-muted-foreground"
          )}
        >
          {value}
        </span>
        {detail != null && (
          <span className="max-w-full truncate text-xs text-muted-foreground tabular-nums">
            {detail}
          </span>
        )}
      </div>
    </div>
  );
}
