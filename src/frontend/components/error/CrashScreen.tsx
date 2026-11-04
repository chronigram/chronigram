import { useState } from "react";

import { cn } from "cn";
import { Check, Copy, RotateCcw, TriangleAlert } from "lucide-react";

import { Button } from "@/frontend/components/ui/button";
import { copyToClipboard } from "@/frontend/lib/clipboard";
import { extractErrorDetails } from "@/frontend/lib/global-errors";

export interface CrashScreenProps {
  error: unknown;
  full?: boolean;
}

export function CrashScreen({ error, full = false }: CrashScreenProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    const { detail } = extractErrorDetails(error);
    const success = await copyToClipboard(detail);
    if (success) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleReload = () => {
    window.location.reload();
  };

  return (
    <div
      role="alert"
      className={cn(
        "flex flex-col items-center justify-center p-6 text-center bg-background text-foreground",
        full ? "min-h-svh w-full" : "flex-1 min-h-[50vh] w-full"
      )}
    >
      <div className="flex w-full max-w-[320px] flex-col items-center text-center">
        <div
          aria-hidden="true"
          className="mb-4 flex size-14 items-center justify-center rounded-2xl bg-muted text-muted-foreground"
        >
          <TriangleAlert className="size-6.5 shrink-0" />
        </div>
        <h1 className="text-base font-bold tracking-tight">
          Something went wrong
        </h1>
        <p className="mt-1 mb-4 text-[0.8125rem] leading-relaxed text-muted-foreground">
          An unexpected error stopped this page from loading. Nothing was lost.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <Button onClick={handleReload}>
            <RotateCcw className="size-3.5" />
            Reload
          </Button>
          <Button variant="outline" onClick={handleCopy}>
            {copied ? (
              <>
                <Check className="size-3.5" />
                Copied
              </>
            ) : (
              <>
                <Copy className="size-3.5" />
                Copy details
              </>
            )}
          </Button>
        </div>
      </div>
    </div>
  );
}
