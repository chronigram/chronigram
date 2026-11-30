import { readFile } from "node:fs/promises";
import os from "node:os";

import { defineCollector } from "./types";
import type { HostInfo } from "../model";

type MemoryInfo = HostInfo["memory"];
type CpuTotals = { total: number; idle: number };
type CpuSample = CpuTotals & { timestampMs: number };

function parseInteger(value: string | null, minimum: number): number | null {
  if (value == null) return null;
  const trimmed = value.trim();
  if (trimmed.length === 0) return null;
  const parsed = Number(trimmed);
  return Number.isInteger(parsed) && parsed >= minimum ? parsed : null;
}

function parsePositiveInt(value: string | null): number | null {
  return parseInteger(value, 1);
}

function parseNonNegativeInt(value: string | null): number | null {
  return parseInteger(value, 0);
}

async function readText(file: string): Promise<string | null> {
  try {
    return await readFile(file, "utf8");
  } catch {
    return null;
  }
}

export function parseOsRelease(content: string): string | null {
  const match = /^PRETTY_NAME=(.*)$/m.exec(content);
  if (!match?.[1]) return null;
  const value = match[1].trim().replace(/^(['"])(.*)\1$/, "$2");
  return value.length > 0 ? value : null;
}

export function parseProcMeminfo(
  content: string
): { totalBytes: number; availableBytes: number } | null {
  const totalKb = /^MemTotal:\s+(\d+)\s*kB/m.exec(content)?.[1];
  const availableKb = /^MemAvailable:\s+(\d+)\s*kB/m.exec(content)?.[1];
  if (!totalKb || !availableKb) return null;
  return {
    totalBytes: Number(totalKb) * 1024,
    availableBytes: Number(availableKb) * 1024
  };
}

type CgroupMemory = {
  totalBytes: number;
  usedBytes: number;
  availableBytes: number;
  source: "cgroup";
};

export function parseCgroupMemory(input: {
  max: string | null;
  current: string | null;
  stat?: string | null;
}): CgroupMemory | null {
  const totalBytes = parsePositiveInt(input.max);
  if (totalBytes == null) return null;

  const current = parseNonNegativeInt(input.current);
  if (current == null) return null;

  const inactiveFile = Number(
    /^inactive_file\s+(\d+)/m.exec(input.stat ?? "")?.[1] ?? 0
  );
  const usedBytes = Math.min(
    totalBytes,
    Math.max(0, current - (Number.isFinite(inactiveFile) ? inactiveFile : 0))
  );

  return {
    totalBytes,
    usedBytes,
    availableBytes: Math.max(0, totalBytes - usedBytes),
    source: "cgroup"
  };
}

export function computeCpuUsagePercent(
  previous: CpuTotals,
  current: CpuTotals
): number | null {
  const deltaTotal = current.total - previous.total;
  const deltaIdle = current.idle - previous.idle;
  if (deltaTotal <= 0) return null;
  const usage = ((deltaTotal - deltaIdle) / deltaTotal) * 100;
  return Math.round(Math.min(100, Math.max(0, usage)) * 10) / 10;
}

function readCpuSample(nowMs: number): CpuSample {
  let total = 0;
  let idle = 0;
  for (const cpu of os.cpus()) {
    const times = cpu.times;
    idle += times.idle;
    total += times.user + times.nice + times.sys + times.idle + times.irq;
  }
  return { total, idle, timestampMs: nowMs };
}

let baseline: CpuSample | null = null;
let lastUsagePercent: number | null = null;

export function initCpuBaseline(): void {
  baseline = readCpuSample(Date.now());
  lastUsagePercent = null;
}

export function sampleCpuUsage(
  nowMs = Date.now(),
  sample = readCpuSample(nowMs)
): number | null {
  if (!baseline) {
    baseline = sample;
    return null;
  }

  if (nowMs - baseline.timestampMs < 500) return lastUsagePercent;

  const usage = computeCpuUsagePercent(baseline, sample);
  baseline = sample;
  if (usage != null) lastUsagePercent = usage;
  return usage ?? lastUsagePercent;
}

export function resetCpuSamplerForTest(): void {
  baseline = null;
  lastUsagePercent = null;
}

async function detectContainer(): Promise<boolean> {
  const markers = await Promise.all([
    readText("/.dockerenv"),
    readText("/run/.containerenv"),
    readText("/proc/1/cgroup")
  ]);
  if (markers[0] != null || markers[1] != null) return true;
  if (/docker|podman|containerd|kubepods|lxc/i.test(markers[2] ?? "")) {
    return true;
  }
  return parsePositiveInt(await readText("/sys/fs/cgroup/memory.max")) != null;
}

type StaticHostInfo = {
  os: HostInfo["os"];
  environment: HostInfo["environment"];
  cpuModel: string;
  cores: number;
};

let staticInfo: Promise<StaticHostInfo> | null = null;

function loadStaticInfo(): Promise<StaticHostInfo> {
  staticInfo ??= (async () => {
    const [osRelease, isContainer] = await Promise.all([
      readText("/etc/os-release"),
      detectContainer()
    ]);
    const cpus = os.cpus();
    return {
      os: {
        name: (osRelease && parseOsRelease(osRelease)) || os.type(),
        kernel: os.release(),
        platform: process.platform,
        arch: process.arch,
        hostname: os.hostname()
      },
      environment: isContainer ? "container" : "host",
      cpuModel: cpus[0]?.model.trim() || "Unknown CPU",
      cores: cpus.length
    };
  })();
  return staticInfo;
}

async function readCgroupMemory(): Promise<CgroupMemory | null> {
  const [max, current, stat] = await Promise.all([
    readText("/sys/fs/cgroup/memory.max"),
    readText("/sys/fs/cgroup/memory.current"),
    readText("/sys/fs/cgroup/memory.stat")
  ]);
  const memory = parseCgroupMemory({ max, current, stat });
  if (!memory || memory.totalBytes > os.totalmem()) return null;
  return memory;
}

async function readMemory(): Promise<MemoryInfo> {
  if (process.platform === "linux") {
    const cgroup = await readCgroupMemory();
    if (cgroup) return cgroup;

    const meminfo = parseProcMeminfo((await readText("/proc/meminfo")) ?? "");
    if (meminfo) {
      return {
        ...meminfo,
        usedBytes: Math.max(0, meminfo.totalBytes - meminfo.availableBytes),
        source: "host"
      };
    }
  }

  const totalBytes = os.totalmem();
  const availableBytes = os.freemem();
  return {
    totalBytes,
    availableBytes,
    usedBytes: Math.max(0, totalBytes - availableBytes),
    source: "host"
  };
}

function readLoadAvg(): [number, number, number] | null {
  if (process.platform === "win32") return null;
  const [one, five, fifteen] = os.loadavg();
  if (one == null || five == null || fifteen == null) return null;
  const round = (value: number) => Math.round(value * 100) / 100;
  return [round(one), round(five), round(fifteen)];
}

export const hostCollector = defineCollector<HostInfo>({
  key: "host",
  ttlMs: 0,
  async collect() {
    const [info, memory] = await Promise.all([loadStaticInfo(), readMemory()]);
    return {
      os: info.os,
      environment: info.environment,
      cpu: {
        model: info.cpuModel,
        cores: info.cores,
        usagePercent: sampleCpuUsage(),
        loadAvg: readLoadAvg()
      },
      memory,
      uptimeSeconds: Math.floor(os.uptime())
    };
  }
});
