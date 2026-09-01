import { useRef, useState } from "react";

import {
  ChevronDown,
  ChevronUp,
  CircleAlert,
  CircleCheck,
  LoaderCircle,
  RotateCw,
  X
} from "lucide-react";

import { useSession } from "@/frontend/api/auth";
import { Button } from "@/frontend/components/ui/button";
import { cn } from "@/frontend/lib/utils";

import { uploadManager, type UploadItem } from "./manager";
import { useUploads } from "./useUploads";

const STATUS_LABEL: Record<Exclude<UploadItem["status"], "error">, string> = {
  queued: "Waiting",
  uploading: "Uploading",
  done: "Uploaded"
};

// Hide previews without a session or when the signed-in user changes.
export function UploadOverlay() {
  const uploads = useUploads();
  const { data: session } = useSession();
  const [expanded, setExpanded] = useState(false);

  const userId = session?.user.id;
  const prevUserId = useRef<string | undefined>(undefined);
  const sessionChanged =
    prevUserId.current !== undefined && prevUserId.current !== userId;
  prevUserId.current = userId;

  if (!session || sessionChanged) return null;
  if (uploads.length === 0) return null;

  const busy = uploads.some(
    item => item.status === "queued" || item.status === "uploading"
  );
  const done = uploads.filter(item => item.status === "done");
  const failed = uploads.filter(item => item.status === "error");
  const canRetry = uploads.some(
    item => item.status === "error" && item.retryable
  );
  const label = busy
    ? `Uploading ${done.length}/${uploads.length}`
    : failed.length > 0
      ? `${failed.length} failed`
      : `Uploaded ${done.length}`;
  const Chevron = expanded ? ChevronDown : ChevronUp;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-x-0 bottom-24 z-50 mx-auto flex w-[calc(100%-2.5rem)] max-w-xs flex-col-reverse gap-2"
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
          {uploads.map(item => (
            <UploadRow key={item.id} item={item} />
          ))}
        </ul>
      )}
    </div>
  );
}

function UploadRow({ item }: { item: UploadItem }) {
  return (
    <li className="flex items-center gap-2 rounded-xl px-2 py-1.5">
      <img
        src={item.previewUrl}
        alt=""
        className="size-10 shrink-0 rounded-md object-cover"
      />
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
          {item.status === "error" ? item.error : STATUS_LABEL[item.status]}
        </p>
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
