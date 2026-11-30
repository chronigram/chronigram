const BYTE_UNITS = ["B", "KB", "MB", "GB", "TB"] as const;

export function formatBytes(value: number | null): string {
  if (value == null) return "Unavailable";
  if (!Number.isFinite(value) || value <= 0) return "0 B";

  const exponent = Math.min(
    Math.floor(Math.log(value) / Math.log(1024)),
    BYTE_UNITS.length - 1
  );
  const amount = value / 1024 ** exponent;
  const formatted =
    exponent === 0 || amount >= 100
      ? Math.round(amount)
      : amount >= 10
        ? amount.toFixed(1)
        : amount.toFixed(2);
  return `${formatted} ${BYTE_UNITS[exponent]}`;
}

export function formatAppVersion(version: string): string {
  return version === "dev" || version.startsWith("v") ? version : `v${version}`;
}

export function formatFileCount(count: number): string {
  return `${count.toLocaleString()} ${count === 1 ? "file" : "files"}`;
}

export function formatUptime(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const days = Math.floor(total / 86_400);
  const hours = Math.floor((total % 86_400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  if (days > 0) return `${days}d ${hours}h ${minutes}m`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
}

export function percentOf(part: number, total: number): number {
  if (!Number.isFinite(part) || !Number.isFinite(total) || total <= 0) return 0;
  return Math.min(100, Math.max(0, (part / total) * 100));
}

export function formatPercent(value: number | null, digits = 1): string {
  if (value == null || !Number.isFinite(value)) return "N/A";
  return `${value.toFixed(digits)}%`;
}

export function formatRelativeScanTime(
  scannedAt: string | null,
  now = Date.now()
): string {
  if (!scannedAt) return "never";
  const scanned = Date.parse(scannedAt);
  if (Number.isNaN(scanned)) return "never";

  const minutes = Math.floor(Math.max(0, now - scanned) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}
