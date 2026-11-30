import { collectSystemInfo } from "./collectors";
import { initCpuBaseline } from "./collectors/host";
import type { SystemCollectorKey, SystemInfo } from "./model";

export function initSystemCollectors(): void {
  initCpuBaseline();
}

export function getSystemInfo(): Promise<SystemInfo> {
  return collectSystemInfo({ forceRefresh: false });
}

export function refreshSystemInfo(
  collectors?: readonly SystemCollectorKey[]
): Promise<SystemInfo> {
  return collectSystemInfo({ forceRefresh: true }, collectors);
}
