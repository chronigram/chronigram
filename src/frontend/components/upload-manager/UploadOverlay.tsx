import { useRef, useState, useSyncExternalStore } from "react";

import { cn } from "cn";
import {
  ChevronDown,
  ChevronUp,
  CircleAlert,
  CircleCheck,
  LoaderCircle,
  Play,
  RotateCw,
  X
} from "lucide-react";

import { useSession } from "@/frontend/api/auth";
import { Button } from "@/frontend/components/ui/button";
import { useWakeLock } from "@/frontend/hooks/useWakeLock";

import { uploadManager, type UploadItem } from "./queue/manager";
import { postQueue, type PendingPost } from "./queue/post-queue";
import { usePendingPosts } from "./usePendingPosts";
import { useUploads } from "./useUploads";

const STATUS_LABEL: Record<Exclude<UploadItem["status"], "error">, string> = {
  queued: "Waiting",
  optimizing: "Optimizing video…",
  uploading: "Uploading",
  done: "Uploaded"
};

export function formatEtaSeconds(etaSeconds?: number | null): string | null {
  if (
    typeof etaSeconds !== "number" ||
    !Number.isFinite(etaSeconds) ||
    etaSeconds < 0
  ) {
    return null;
  }
  const totalSeconds = Math.round(etaSeconds);
  if (totalSeconds < 60) {
    return `${totalSeconds}s`;
  }
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return seconds === 0 ? `${minutes}m` : `${minutes}m ${seconds}s`;
}

export function formatOverlaySummaryLabel(args: {
  publishing: boolean;
  optimizingItems: Pick<UploadItem, "progress">[];
  busy: boolean;
  doneCount: number;
  totalCount: number;
  failedCount: number;
}): string {
  const {
    publishing,
    optimizingItems,
    busy,
    doneCount,
    totalCount,
    failedCount
  } = args;
  if (publishing) {
    return "Publishing post…";
  }
  if (optimizingItems.length > 0) {
    const firstProgress = optimizingItems[0]?.progress;
    if (
      optimizingItems.length === 1 &&
      typeof firstProgress === "number" &&
      firstProgress > 0
    ) {
      return `Optimizing ${Math.round(firstProgress * 100)}%`;
    }
    return "Optimizing video…";
  }
  if (busy) {
    return `Uploading ${doneCount}/${totalCount}`;
  }
  if (failedCount > 0) {
    return `${failedCount} failed`;
  }
  return `Uploaded ${doneCount}`;
}

export function formatUploadRowStatus(
  item: Pick<UploadItem, "status" | "error" | "progress" | "etaSeconds">
): { text: string; progress: number | null } {
  if (item.status === "error") {
    return { text: item.error ?? "Upload failed", progress: null };
  }
  if (item.status === "optimizing") {
    if (typeof item.progress === "number" && item.progress > 0) {
      const pct = Math.round(item.progress * 100);
      const eta = formatEtaSeconds(item.etaSeconds);
      const text = eta ? `Optimizing ${pct}% · ~${eta}` : `Optimizing ${pct}%`;
      return { text, progress: item.progress };
    }
    return {
      text: STATUS_LABEL.optimizing,
      progress: typeof item.progress === "number" ? item.progress : null
    };
  }
  if (item.status === "uploading") {
    if (typeof item.progress === "number") {
      return {
        text: `Uploading ${Math.round(item.progress * 100)}%`,
        progress: item.progress
      };
    }
    return { text: STATUS_LABEL.uploading, progress: null };
  }
  return { text: STATUS_LABEL[item.status], progress: null };
}

const POST_STATUS_LABEL: Record<PendingPost["status"], string> = {
  waiting: "Waiting for uploads…",
  publishing: "Publishing…",
  published: "Post published",
  blocked: "Waiting on failed uploads",
  failed: "Not published"
};

// Hide previews without a session or when the signed-in user changes.
export function UploadOverlay() {
  const uploads = useUploads();
  const pendingPosts = usePendingPosts();
  const { data: session } = useSession();
  const [expanded, setExpanded] = useState(false);

  const userId = session?.user.id;
  const prevUserId = useRef<string | undefined>(undefined);
  const sessionChanged =
    prevUserId.current !== undefined && prevUserId.current !== userId;
  prevUserId.current = userId;

  const isOptimizing = Boolean(
    session &&
    !sessionChanged &&
    uploads.some(item => item.status === "optimizing")
  );
  useWakeLock(isOptimizing);
  const nativeCaptureSource = useSyncExternalStore(
    uploadManager.subscribeNativeCapture,
    uploadManager.getNativeCaptureSource
  );

  if (!session || sessionChanged) return null;
  if (uploads.length === 0 && pendingPosts.length === 0) return null;

  const publishing = pendingPosts.some(post => post.status === "publishing");
  const optimizingItems = uploads.filter(item => item.status === "optimizing");
  const busy =
    publishing ||
    uploads.some(
      item =>
        item.status === "queued" ||
        item.status === "optimizing" ||
        item.status === "uploading"
    );
  const done = uploads.filter(item => item.status === "done");
  const failed = uploads.filter(item => item.status === "error");
  const canRetry = uploads.some(
    item => item.status === "error" && item.retryable
  );
  const label = formatOverlaySummaryLabel({
    publishing,
    optimizingItems,
    busy,
    doneCount: done.length,
    totalCount: uploads.length,
    failedCount: failed.length
  });
  const Chevron = expanded ? ChevronDown : ChevronUp;

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-auto mx-auto flex w-full max-w-xs flex-col-reverse gap-2"
    >
      <div className="flex items-center gap-1 rounded-[1.4rem] border border-white/60 bg-white/55 p-1.5 shadow-[0_18px_45px_-16px_rgb(15_23_42/0.45)] backdrop-blur-2xl backdrop-saturate-150 dark:border-white/15 dark:bg-zinc-950/55">
        <span className="grid size-8 shrink-0 place-items-center">
          {busy ? (
            <LoaderCircle
              aria-hidden="true"
              className="size-4.5 animate-spin text-primary"
            />
          ) : failed.length > 0 ? (
            <CircleAlert
              aria-hidden="true"
              className="size-4.5 text-destructive"
            />
          ) : (
            <CircleCheck aria-hidden="true" className="size-4.5 text-primary" />
          )}
        </span>
        <p className="min-w-0 flex-1 truncate text-xs font-medium">{label}</p>
        {canRetry && (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Retry failed uploads"
            onClick={() => uploadManager.retryAllFailed()}
          >
            <RotateCw aria-hidden="true" />
          </Button>
        )}
        {!busy && (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Dismiss uploads"
            onClick={() => uploadManager.clear()}
          >
            <X aria-hidden="true" />
          </Button>
        )}
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={expanded ? "Hide upload details" : "Show upload details"}
          aria-expanded={expanded}
          onClick={() => setExpanded(current => !current)}
        >
          <Chevron aria-hidden="true" />
        </Button>
      </div>
      {expanded && (
        <ul className="flex max-h-64 flex-col gap-1 overflow-y-auto rounded-2xl border border-white/60 bg-white/70 p-1 shadow-[0_18px_45px_-16px_rgb(15_23_42/0.45)] backdrop-blur-2xl backdrop-saturate-150 dark:border-white/15 dark:bg-zinc-950/70">
          {pendingPosts.map(post => (
            <PendingPostRow key={post.id} post={post} />
          ))}
          {uploads.map(item => (
            <UploadRow key={item.id} item={item} />
          ))}
        </ul>
      )}
      {nativeCaptureSource && (
        <video
          key={nativeCaptureSource.url}
          src={nativeCaptureSource.url}
          muted
          playsInline
          preload="auto"
          aria-hidden="true"
          className="pointer-events-none size-px opacity-[0.01]"
          ref={el => {
            if (el) nativeCaptureSource.onReady(el);
          }}
        />
      )}
    </div>
  );
}

function PendingPostRow({ post }: { post: PendingPost }) {
  const failed = post.status === "failed";
  return (
    <li className="flex items-center gap-2 rounded-xl bg-accent/40 px-2 py-1.5">
      <span className="grid size-10 shrink-0 place-items-center">
        {post.status === "published" ? (
          <CircleCheck aria-hidden="true" className="size-4.5 text-primary" />
        ) : post.status === "blocked" || failed ? (
          <CircleAlert
            aria-hidden="true"
            className="size-4.5 text-destructive"
          />
        ) : (
          <LoaderCircle
            aria-hidden="true"
            className="size-4.5 animate-spin text-primary"
          />
        )}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-xs font-medium">
          {post.caption || "New post"}
        </p>
        <p
          className={cn(
            "text-[0.6875rem]",
            failed || post.status === "blocked"
              ? "text-destructive"
              : "text-muted-foreground"
          )}
        >
          {failed
            ? (post.error ?? POST_STATUS_LABEL.failed)
            : POST_STATUS_LABEL[post.status]}
        </p>
      </div>
      {failed && (
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Retry publishing post"
          onClick={() => postQueue.retryPublish(post.id)}
        >
          <RotateCw aria-hidden="true" />
        </Button>
      )}
      {/* No discard while publishing: the request can't be cancelled. */}
      {post.status !== "publishing" && (
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Discard post"
          onClick={() => postQueue.discard(post.id)}
        >
          <X aria-hidden="true" />
        </Button>
      )}
    </li>
  );
}

function UploadRow({ item }: { item: UploadItem }) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const isVideo = item.kind === "video";
  const previewSrc = item.previewUrl;
  const showVideoPlaceholder = !previewSrc || failedSrc === previewSrc;
  const { text: statusText, progress } = formatUploadRowStatus(item);

  return (
    <li className="flex items-center gap-2 rounded-xl px-2 py-1.5">
      <div className="relative size-10 shrink-0 overflow-hidden rounded-md bg-muted">
        {isVideo ? (
          showVideoPlaceholder ? (
            <div className="grid size-full place-items-center bg-zinc-800 text-zinc-400">
              <Play className="size-4 fill-current text-white/70" />
            </div>
          ) : (
            <>
              <img
                src={previewSrc}
                alt=""
                onError={() => setFailedSrc(previewSrc)}
                className="size-full object-cover"
              />
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/20">
                <Play className="size-3.5 fill-white text-white drop-shadow-xs" />
              </div>
            </>
          )
        ) : (
          <img
            src={item.previewUrl}
            alt=""
            className="size-full object-cover"
          />
        )}
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-xs font-medium">{item.fileName}</p>
        <p
          className={cn(
            "text-[0.6875rem]",
            item.status === "error"
              ? "text-destructive"
              : "text-muted-foreground"
          )}
        >
          {statusText}
        </p>
        {progress !== null && (
          <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-secondary">
            <div
              className="h-full bg-primary transition-all duration-150"
              style={{ width: `${Math.round(progress * 100)}%` }}
            />
          </div>
        )}
      </div>
      {item.status === "error" && item.retryable && (
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`Retry ${item.fileName}`}
          onClick={() => uploadManager.retry(item.id)}
        >
          <RotateCw aria-hidden="true" />
        </Button>
      )}
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={`Remove ${item.fileName}`}
        onClick={() => uploadManager.remove(item.id)}
      >
        <X aria-hidden="true" />
      </Button>
    </li>
  );
}
