import { cn } from "cn";
import { CircleAlert, HardDrive, RefreshCw } from "lucide-react";

import type { StorageInfo } from "@/backend/modules/system/model";
import { Button } from "@/frontend/components/ui/button";

import { MetricCard } from "./MetricCard";
import { MetricRow } from "./MetricRow";
import { PathRow } from "./PathRow";
import { UsageBar } from "./UsageBar";
import {
  formatBytes,
  formatFileCount,
  formatPercent,
  formatRelativeScanTime,
  percentOf
} from "../format";

type StorageSectionProps = {
  storage: StorageInfo | null;
  onRescan: () => void;
  rescanning: boolean;
  rescanError: string | null;
};

export function StorageSection({
  storage,
  onRescan,
  rescanning,
  rescanError
}: StorageSectionProps) {
  if (!storage) {
    return (
      <MetricCard
        title="Storage"
        icon={HardDrive}
        unavailable
        unavailableLabel="Storage"
      />
    );
  }

  const chronigram = storage.chronigram;
  const volume = storage.volume;
  const scannedLabel = chronigram.scannedAt
    ? `Scanned ${formatRelativeScanTime(chronigram.scannedAt)}`
    : "Not scanned";

  return (
    <MetricCard
      title="Storage"
      icon={HardDrive}
      action={
        <>
          <span className="text-xs whitespace-nowrap text-muted-foreground">
            {rescanning ? "Scanning…" : scannedLabel}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onRescan}
            disabled={rescanning}
            className="h-7 gap-1 px-1.5 has-[>svg]:px-1.5 text-xs text-primary"
          >
            <RefreshCw
              aria-hidden="true"
              className={cn("size-3.5", rescanning && "animate-spin")}
            />
            Rescan
          </Button>
        </>
      }
    >
      {rescanError && (
        <div
          role="alert"
          className="flex items-start gap-2 px-4 py-3 text-[13px] text-destructive"
        >
          <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span>{rescanError}</span>
        </div>
      )}
      {volume ? (
        <UsageBar
          label="Disk volume"
          value={
            <>
              <strong className="font-semibold text-foreground">
                {formatBytes(volume.usedBytes)}
              </strong>
              {` / ${formatBytes(volume.totalBytes)} (${formatPercent(percentOf(volume.usedBytes, volume.totalBytes), 0)})`}
            </>
          }
          percent={percentOf(volume.usedBytes, volume.totalBytes)}
          dangerAt={88}
          detail={`${formatBytes(volume.availableBytes)} available`}
        />
      ) : (
        <MetricRow label="Disk volume" value="Unavailable" muted />
      )}
      <MetricRow
        label="Chronigram total"
        value={formatBytes(chronigram.totalBytes)}
      />
      <MetricRow
        label="Media"
        value={formatBytes(chronigram.mediaBytes)}
        detail={
          chronigram.mediaFileCount == null
            ? undefined
            : `${formatFileCount(chronigram.mediaFileCount)} (originals + variants)`
        }
      />
      <MetricRow
        label="Database"
        value={formatBytes(chronigram.databaseBytes)}
        detail="SQLite + WAL"
      />
      {chronigram.tempBytes != null && chronigram.tempBytes > 0 && (
        <MetricRow
          label="Temporary files"
          value={formatBytes(chronigram.tempBytes)}
          muted
        />
      )}
      <PathRow label="Data directory" value={storage.paths.dataDir} />
      <PathRow label="Database file" value={storage.paths.dbPath} />
      <PathRow label="Media directory" value={storage.paths.mediaDir} />
    </MetricCard>
  );
}
