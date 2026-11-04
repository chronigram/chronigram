import { useEffect, useState, useSyncExternalStore } from "react";

import { cn } from "cn";
import { ChevronDown, RotateCcw, TriangleAlert, X } from "lucide-react";

import { Button } from "@/frontend/components/ui/button";
import {
  dismissCrash,
  getSnapshot,
  subscribe
} from "@/frontend/lib/global-errors";

export function CrashBanner() {
  const crash = useSyncExternalStore(subscribe, getSnapshot);
  const [showDetails, setShowDetails] = useState(false);

  useEffect(() => {
    setShowDetails(false);
  }, [crash?.key]);

  if (!crash) {
    return null;
  }

  const stack =
    crash.detail && crash.detail !== crash.message
      ? crash.detail.startsWith(crash.message)
        ? crash.detail.slice(crash.message.length).replace(/^\n+/, "")
        : crash.detail
      : null;

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Crash notification"
      className="pointer-events-auto mx-auto w-full max-w-md rounded-xl border border-border bg-card p-2.5 text-card-foreground shadow-sm transition-all duration-200 animate-in fade-in slide-in-from-bottom-2"
    >
      <div className="flex items-center gap-2.5">
        <div
          aria-hidden="true"
          className="flex size-7.5 shrink-0 items-center justify-center rounded-[9px] bg-destructive/12 text-destructive"
        >
          <TriangleAlert className="size-4 shrink-0" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 text-xs font-semibold leading-tight">
            <span>Something went wrong</span>
            {crash.occurrences > 1 && (
              <span className="rounded-full bg-destructive/12 px-1.5 py-0.5 text-[0.625rem] font-semibold text-destructive">
                ×{crash.occurrences}
              </span>
            )}
          </div>
          <div
            className="truncate font-mono text-[0.6875rem] text-muted-foreground mt-0.5"
            title={crash.message}
          >
            {crash.message}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <Button
            size="sm"
            className="h-7 gap-1 px-2.5 text-xs font-medium"
            onClick={() => window.location.reload()}
          >
            <RotateCcw className="size-3" />
            Reload
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="h-7 gap-1 px-2 text-xs font-medium text-muted-foreground hover:text-foreground"
            onClick={() => setShowDetails(!showDetails)}
            aria-expanded={showDetails}
          >
            Details
            <ChevronDown
              className={cn(
                "size-3 transition-transform duration-200",
                showDetails && "rotate-180"
              )}
            />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            className="size-7 text-muted-foreground hover:text-foreground"
            onClick={dismissCrash}
            aria-label="Dismiss"
          >
            <X className="size-3.5" />
          </Button>
        </div>
      </div>
      {showDetails && (
        <div className="mt-2 max-h-28 overflow-auto rounded-lg bg-muted p-2 font-mono text-[0.65625rem] leading-relaxed text-muted-foreground select-text whitespace-pre">
          <div className="font-semibold text-destructive">{crash.message}</div>
          {stack && <div>{stack}</div>}
        </div>
      )}
    </div>
  );
}
