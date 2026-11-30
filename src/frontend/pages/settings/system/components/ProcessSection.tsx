import { Activity } from "lucide-react";

import type { ProcessInfo } from "@/backend/modules/system/model";

import { MetricCard } from "./MetricCard";
import { MetricRow } from "./MetricRow";
import { formatAppVersion, formatBytes, formatUptime } from "../format";

type ProcessSectionProps = {
  process: ProcessInfo | null;
};

export function ProcessSection({ process }: ProcessSectionProps) {
  if (!process) {
    return (
      <MetricCard
        title="Chronigram"
        icon={Activity}
        unavailable
        unavailableLabel="Process"
      />
    );
  }

  return (
    <MetricCard title="Chronigram" icon={Activity}>
      <MetricRow
        label="Version"
        value={formatAppVersion(process.appVersion)}
        detail={`Bun ${process.bunVersion} · ${process.nodeEnv}`}
      />
      <MetricRow
        label="Process RAM (RSS)"
        value={formatBytes(process.memory.rssBytes)}
        detail={`Heap ${formatBytes(process.memory.heapUsedBytes)} / ${formatBytes(process.memory.heapTotalBytes)}`}
      />
      <MetricRow
        label="Process uptime"
        value={formatUptime(process.uptimeSeconds)}
        detail={`PID ${process.pid}`}
      />
    </MetricCard>
  );
}
