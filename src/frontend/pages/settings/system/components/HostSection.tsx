import { Cpu } from "lucide-react";

import type { HostInfo } from "@/backend/modules/system/model";

import { MetricCard } from "./MetricCard";
import { MetricRow } from "./MetricRow";
import { UsageBar } from "./UsageBar";
import { formatBytes, formatPercent, formatUptime, percentOf } from "../format";

type HostSectionProps = {
  host: HostInfo | null;
};

export function HostSection({ host }: HostSectionProps) {
  if (!host) {
    return (
      <MetricCard title="Host" icon={Cpu} unavailable unavailableLabel="Host" />
    );
  }

  const memoryPercent = percentOf(
    host.memory.usedBytes,
    host.memory.totalBytes
  );
  const memoryLabel =
    host.memory.source === "cgroup" ? "Memory (container limit)" : "Memory";
  const loadAvg = host.cpu.loadAvg;

  return (
    <MetricCard
      title="Host"
      icon={Cpu}
      badge={
        host.environment === "container" ? (
          <span className="normal-case rounded-full bg-primary/12 px-1.5 py-px text-[11px] font-medium tracking-normal text-primary">
            Container
          </span>
        ) : undefined
      }
    >
      <MetricRow
        label="OS"
        value={host.os.name}
        detail={`${host.os.kernel} · ${host.os.arch}`}
      />
      <MetricRow label="Hostname" value={host.os.hostname} />
      <UsageBar
        label="CPU"
        value={
          <>
            <strong className="font-semibold text-foreground">
              {formatPercent(host.cpu.usagePercent)}
            </strong>
            {` · ${host.cpu.cores} cores`}
          </>
        }
        percent={host.cpu.usagePercent ?? 0}
        dangerAt={85}
        detail={
          <>
            <span className="max-w-full truncate">{host.cpu.model}</span>
            {loadAvg && (
              <span>
                Load {loadAvg.map(value => value.toFixed(2)).join(" · ")}
              </span>
            )}
          </>
        }
      />
      <UsageBar
        label={memoryLabel}
        value={
          <>
            <strong className="font-semibold text-foreground">
              {formatBytes(host.memory.usedBytes)}
            </strong>
            {` / ${formatBytes(host.memory.totalBytes)} (${formatPercent(memoryPercent, 0)})`}
          </>
        }
        percent={memoryPercent}
        dangerAt={85}
        detail={`${formatBytes(host.memory.availableBytes)} available`}
      />
      <MetricRow label="Host uptime" value={formatUptime(host.uptimeSeconds)} />
    </MetricCard>
  );
}
