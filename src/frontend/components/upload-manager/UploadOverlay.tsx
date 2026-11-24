import { useRef, useState } from "react";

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

import { uploadManager, type UploadItem } from "./manager";
import { postQueue, type PendingPost } from "./post-queue";
import { usePendingPosts } from "./usePendingPosts";
import { useUploads } from "./useUploads";

const STATUS_LABEL: Record<Exclude<UploadItem["status"], "error">, string> = {
  queued: "Waiting",
  uploading: "Uploading",
  done: "Uploaded"
};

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

  if (!session || sessionChanged) return null;
  if (uploads.length === 0 && pendingPosts.length === 0) return null;

  const publishing = pendingPosts.some(post => post.status === "publishing");
  const busy =
    publishing ||
    uploads.some(
      item => item.status === "queued" || item.status === "uploading"
    );
  const done = uploads.filter(item => item.status === "done");
  const failed = uploads.filter(item => item.status === "error");
  const canRetry = uploads.some(
    item => item.status === "error" && item.retryable
  );
  const label = publishing
    ? "Publishing post…"
    : busy
      ? `Uploading ${done.length}/${uploads.length}`
      : failed.length > 0
        ? `${failed.length} failed`
        : `Uploaded ${done.length}`;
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
  const progress =
    item.status === "uploading" && typeof item.progress === "number"
      ? item.progress
      : null;
  const statusText =
    item.status === "error"
      ? item.error
      : progress !== null
        ? `Uploading ${Math.round(progress * 100)}%`
        : STATUS_LABEL[item.status];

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
