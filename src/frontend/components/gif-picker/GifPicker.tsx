import { useState } from "react";

import { useMediaQuery } from "@uidotdev/usehooks";

import type { GifPickerItem } from "@/backend/modules/gifs/model";
import { Button } from "@/frontend/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger
} from "@/frontend/components/ui/dialog";
import {
  Popover,
  PopoverContent,
  PopoverTrigger
} from "@/frontend/components/ui/popover";
import type { GifSearchProvider } from "@/shared/gifs";

import { GifPickerContent } from "./GifPickerContent";

export function GifPicker({
  provider,
  onSelect,
  disabled = false
}: {
  provider: GifSearchProvider;
  onSelect: (gif: GifPickerItem) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [sessionKey, setSessionKey] = useState(0);
  const isDesktop = useMediaQuery("(min-width: 768px)");

  function resetSearch() {
    setSessionKey(current => current + 1);
  }

  function handleOpenChange(next: boolean) {
    setOpen(next);
    if (next) resetSearch();
  }

  function handleSelect(gif: GifPickerItem) {
    setOpen(false);
    onSelect(gif);
  }

  const trigger = (
    <Button
      type="button"
      variant="ghost"
      size="icon-xs"
      className="size-8 rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
      disabled={disabled}
      aria-label="Add GIF"
    >
      <span
        aria-hidden="true"
        className="rounded-lg border border-current px-1 py-0.5 text-[8px] leading-none font-bold tracking-[0.04em]"
      >
        GIF
      </span>
    </Button>
  );

  if (isDesktop) {
    return (
      <Popover open={open} onOpenChange={handleOpenChange}>
        <PopoverTrigger asChild>{trigger}</PopoverTrigger>
        <PopoverContent
          side="top"
          align="end"
          sideOffset={8}
          className="w-[356px] overflow-hidden p-0!"
        >
          <GifPickerContent
            key={sessionKey}
            provider={provider}
            open={open}
            onSelect={handleSelect}
            autoFocus
            className="h-[400px]"
          />
        </PopoverContent>
      </Popover>
    );
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent
        showCloseButton={false}
        onOpenAutoFocus={event => event.preventDefault()}
        onPointerDown={event => {
          if (event.target === event.currentTarget) handleOpenChange(false);
        }}
        className="grid h-dvh max-w-none content-end gap-0! rounded-none border-0 bg-transparent p-0! shadow-none sm:max-w-none"
      >
        <DialogTitle className="sr-only">GIF picker</DialogTitle>
        <DialogDescription className="sr-only">
          Search and pick a GIF to attach to your comment.
        </DialogDescription>
        <div className="flex h-[75dvh] max-h-[75dvh] w-full flex-col overflow-hidden rounded-t-2xl border-t bg-popover text-popover-foreground shadow-xl">
          <GifPickerContent
            key={sessionKey}
            provider={provider}
            open={open}
            onSelect={handleSelect}
            className="h-full"
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}
