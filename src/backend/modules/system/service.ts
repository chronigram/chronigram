import { collectSystemInfo } from "./collectors";
import { initCpuBaseline } from "./collectors/host";
import type { SystemAbout, SystemCollectorKey, SystemInfo } from "./model";

export function initSystemCollectors(): void {
  initCpuBaseline();
}

export function getSystemAbout(): SystemAbout {
  return {
    version: process.env.CHRONIGRAM_VERSION ?? "dev",
    update: { status: "unavailable" }
  };
}

export function getSystemInfo(): Promise<SystemInfo> {
  return collectSystemInfo({ forceRefresh: false });
}

export function refreshSystemInfo(
  collectors?: readonly SystemCollectorKey[]
): Promise<SystemInfo> {
  return collectSystemInfo({ forceRefresh: true }, collectors);
}
