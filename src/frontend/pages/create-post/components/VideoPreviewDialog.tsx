import { useLayoutEffect, useState } from "react";

import { cn } from "cn";

import {
  Dialog,
  DialogContent,
  DialogTitle
} from "@/frontend/components/ui/dialog";
import { toVideoBlob } from "@/frontend/lib/media";

type VideoPreviewDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  file: File;
  poster?: string;
};

export function VideoPreviewDialog({
  open,
  onOpenChange,
  file,
  poster
}: VideoPreviewDialogProps) {
  const [src, setSrc] = useState<string | null>(null);
  const [hasFrame, setHasFrame] = useState(false);
  const [hasError, setHasError] = useState(false);
  const [failedPoster, setFailedPoster] = useState<string | null>(null);

  useLayoutEffect(() => {
    setHasFrame(false);
    setHasError(false);
    setFailedPoster(null);
    if (!open) {
      setSrc(null);
      return;
    }
    const url = URL.createObjectURL(toVideoBlob(file));
    setSrc(url);
    return () => {
      URL.revokeObjectURL(url);
      setSrc(null);
    };
  }, [open, file]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="fixed inset-0 top-0 left-0 z-50 flex h-dvh w-screen max-w-none translate-x-0 translate-y-0 items-center justify-center gap-0 rounded-none border-0 bg-black/95 p-4 text-white sm:max-w-none [&_[data-slot=dialog-close]]:text-white [&_[data-slot=dialog-close]]:data-[state=open]:text-white [&_[data-slot=dialog-close]]:data-[state=open]:bg-transparent [&_[data-slot=dialog-close]]:hover:opacity-100 [&_[data-slot=dialog-close]]:z-10"
        onClick={e => {
          if (e.target === e.currentTarget) {
            onOpenChange(false);
          }
        }}
      >
        <DialogTitle className="sr-only">Video preview</DialogTitle>
        <div
          className="relative flex h-full w-full items-center justify-center overflow-hidden"
          onClick={e => {
            if (e.target === e.currentTarget) {
              onOpenChange(false);
            }
          }}
        >
          {poster && failedPoster !== poster && !hasFrame && !hasError && (
            <img
              src={poster}
              alt=""
              aria-hidden="true"
              onError={() => setFailedPoster(poster)}
              className="pointer-events-none absolute inset-0 size-full object-contain"
            />
          )}
          {src && (
            <video
              src={src}
              controls
              autoPlay
              playsInline
              preload="auto"
              onLoadedData={() => setHasFrame(true)}
              onError={() => setHasError(true)}
              className={cn(
                "max-h-full max-w-full object-contain transition-opacity duration-200",
                hasFrame ? "opacity-100" : "opacity-0"
              )}
            />
          )}
          {hasError && (
            <div
              role="alert"
              className="absolute inset-0 flex flex-col items-center justify-center bg-black/85 p-4 text-center text-sm font-medium text-white select-none pointer-events-none"
            >
              <p>{"This device can't play this video."}</p>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
