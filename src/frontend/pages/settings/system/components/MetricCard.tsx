import type { ReactNode } from "react";

import type { LucideIcon } from "lucide-react";
import { CircleAlert } from "lucide-react";

import { Card } from "@/frontend/components/ui/card";

type MetricCardProps = {
  title: string;
  icon: LucideIcon;
  badge?: ReactNode;
  action?: ReactNode;
  unavailable?: boolean;
  unavailableLabel?: string;
  children?: ReactNode;
};

export function MetricCard({
  title,
  icon: Icon,
  badge,
  action,
  unavailable = false,
  unavailableLabel = title,
  children
}: MetricCardProps) {
  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2 px-1">
        <h2 className="flex items-center gap-1.5 text-xs font-semibold tracking-[0.04em] text-muted-foreground uppercase">
          <Icon aria-hidden="true" className="size-3.5" />
          {title}
          {badge}
        </h2>
        {action && <div className="flex items-center gap-2">{action}</div>}
      </div>
      <Card className="gap-0 py-0 overflow-hidden divide-y divide-border">
        {unavailable ? (
          <div className="flex items-center gap-2 px-4 py-3.5 text-[13px] text-muted-foreground">
            <CircleAlert aria-hidden="true" className="size-4 shrink-0" />
            {unavailableLabel} metrics are currently unavailable.
          </div>
        ) : (
          children
        )}
      </Card>
    </section>
  );
}
