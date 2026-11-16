import { MEDIA_VARIANT_EDGES, type MediaVariant } from "@/shared/media";

export {
  ACCEPTED_IMAGE_TYPES,
  DEFAULT_DECODABLE_IMAGE_TYPES,
  IMAGE_FILE_MESSAGE,
  MAX_IMAGE_MEGAPIXELS,
  MAX_IMAGE_SIZE_BYTES,
  MAX_PIXELS
} from "@/shared/media";
export type { AcceptedImageType } from "@/shared/media";

export const MEDIA_CACHE_CONTROL = "private, max-age=0, must-revalidate";

export const VARIANTS = {
  thumb: { edge: MEDIA_VARIANT_EDGES.thumb, quality: 80 },
  small: { edge: MEDIA_VARIANT_EDGES.small, quality: 82 }
} as const satisfies Record<MediaVariant, { edge: number; quality: number }>;

export const CLEANUP_POLL_INTERVAL_MS = 30_000; // 30 seconds
export const CLEANUP_BATCH_SIZE = 50;
export const CLEANUP_INITIAL_RETRY_DELAY_MS = 30_000; // 30 seconds
export const CLEANUP_MAX_BACKOFF_MS = 24 * 60 * 60 * 1000; // 24 hours
export const CLEANUP_LEASE_DURATION_MS = 5 * 60 * 1000; // 5 minutes
export const CLEANUP_ENQUEUE_DELAY_MS = 60_000; // 60 seconds
export const CLEANUP_RETENTION_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
export const CLEANUP_PRUNE_BATCH_SIZE = 100;

export const CLEANUP_SWEEP_INTERVAL_MS = 60 * 60 * 1000; // 1 hour
export const CLEANUP_SWEEP_INITIAL_DELAY_MS = 60 * 1000; // 1 minute
export const CLEANUP_SWEEP_ORPHAN_AGE_MS = 48 * 60 * 60 * 1000; // 48 hours
export const CLEANUP_SWEEP_TEMP_FILE_AGE_MS = 60 * 60 * 1000; // 1 hour
