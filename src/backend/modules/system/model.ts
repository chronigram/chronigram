import { z } from "zod";

export const SystemCollectorKeySchema = z.enum(["host", "process", "storage"]);
export type SystemCollectorKey = z.infer<typeof SystemCollectorKeySchema>;

export const HostInfoSchema = z.object({
  os: z.object({
    name: z.string(),
    kernel: z.string(),
    platform: z.string(),
    arch: z.string(),
    hostname: z.string()
  }),
  environment: z.enum(["container", "host"]),
  cpu: z.object({
    model: z.string(),
    cores: z.number().int().nonnegative(),
    usagePercent: z.number().min(0).max(100).nullable(),
    loadAvg: z.tuple([z.number(), z.number(), z.number()]).nullable()
  }),
  memory: z.object({
    totalBytes: z.number().nonnegative(),
    usedBytes: z.number().nonnegative(),
    availableBytes: z.number().nonnegative(),
    source: z.enum(["cgroup", "host"])
  }),
  uptimeSeconds: z.number().nonnegative()
});
export type HostInfo = z.infer<typeof HostInfoSchema>;

export const ProcessInfoSchema = z.object({
  appVersion: z.string(),
  bunVersion: z.string(),
  nodeEnv: z.string(),
  pid: z.number().int().positive(),
  uptimeSeconds: z.number().nonnegative(),
  memory: z.object({
    rssBytes: z.number().nonnegative(),
    heapUsedBytes: z.number().nonnegative(),
    heapTotalBytes: z.number().nonnegative()
  })
});
export type ProcessInfo = z.infer<typeof ProcessInfoSchema>;

export const StorageInfoSchema = z.object({
  driver: z.string(),
  chronigram: z.object({
    totalBytes: z.number().nonnegative(),
    databaseBytes: z.number().nonnegative(),
    mediaBytes: z.number().nonnegative().nullable(),
    tempBytes: z.number().nonnegative().nullable(),
    mediaFileCount: z.number().int().nonnegative().nullable(),
    scannedAt: z.string().nullable()
  }),
  volume: z
    .object({
      totalBytes: z.number().nonnegative(),
      usedBytes: z.number().nonnegative(),
      availableBytes: z.number().nonnegative()
    })
    .nullable(),
  paths: z.object({
    dataDir: z.string(),
    dbPath: z.string(),
    mediaDir: z.string()
  })
});
export type StorageInfo = z.infer<typeof StorageInfoSchema>;

export const SystemInfoSchema = z.object({
  collectedAt: z.string(),
  host: HostInfoSchema.nullable(),
  process: ProcessInfoSchema.nullable(),
  storage: StorageInfoSchema.nullable()
});
export type SystemInfo = z.infer<typeof SystemInfoSchema>;

const UpdateStatusSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("unavailable") }),
  z.object({
    status: z.literal("up-to-date"),
    checkedAt: z.string().nullable()
  }),
  z.object({
    status: z.literal("available"),
    latestVersion: z.string(),
    releaseUrl: z.url({ protocol: /^https?$/ }).nullable(),
    checkedAt: z.string().nullable()
  })
]);
export type UpdateStatus = z.infer<typeof UpdateStatusSchema>;

const ReleaseManifestEntrySchema = z.object({
  version: z.string(),
  releaseUrl: z.string(),
  publishedAt: z.string()
});
export type ReleaseManifestEntry = z.infer<typeof ReleaseManifestEntrySchema>;

export const ReleaseManifestSchema = z.object({
  schemaVersion: z.literal(1),
  updatedAt: z.string(),
  releases: z.object({
    stable: ReleaseManifestEntrySchema.nullable(),
    prerelease: ReleaseManifestEntrySchema.nullable()
  })
});

export const SystemAboutSchema = z.object({
  version: z.string(),
  update: UpdateStatusSchema
});
export type SystemAbout = z.infer<typeof SystemAboutSchema>;

export const RefreshSystemBodySchema = z
  .object({
    collectors: z.array(SystemCollectorKeySchema).min(1).optional()
  })
  .strict()
  .optional();
