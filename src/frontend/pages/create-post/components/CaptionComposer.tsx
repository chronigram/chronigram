import { cn } from "cn";
import { Tag, UserPlus } from "lucide-react";

import { Badge } from "@/frontend/components/ui/badge";
import { Textarea } from "@/frontend/components/ui/textarea";
import { MAX_CAPTION_LENGTH } from "@/shared/posts";

const SHOW_METADATA_CHIPS = false;

type CaptionComposerProps = {
  value: string;
  onChange: (value: string) => void;
};

export function CaptionComposer({ value, onChange }: CaptionComposerProps) {
  const isNearLimit = value.length >= MAX_CAPTION_LENGTH * 0.9;

  return (
    <div className="flex flex-col gap-2">
      <Textarea
        value={value}
        onChange={e => onChange(e.target.value)}
        rows={4}
        maxLength={MAX_CAPTION_LENGTH}
        placeholder="Write a caption…"
        aria-label="Caption (optional)"
        className="min-h-[7.25rem] resize-none rounded-2xl border-0 bg-background px-3.5 py-3.5 text-sm shadow-xs focus-visible:ring-2 focus-visible:ring-primary/20 dark:bg-input/30"
      />

      <div className="flex flex-wrap items-center justify-between gap-2 p-0.5">
        <div
          className={cn(
            "flex flex-wrap items-center gap-1.5",
            !SHOW_METADATA_CHIPS && "hidden"
          )}
        >
          <button
            type="button"
            onClick={() => {}}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-md bg-secondary px-2 py-1 text-xs text-secondary-foreground transition-colors hover:bg-secondary/80 active:scale-95"
          >
            <UserPlus className="size-3.5 text-primary" />
            <span>People</span>
            <Badge variant="secondary" className="px-1 py-0 text-[10px]">
              0
            </Badge>
          </button>
          <button
            type="button"
            onClick={() => {}}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-md bg-secondary px-2 py-1 text-xs text-secondary-foreground transition-colors hover:bg-secondary/80 active:scale-95"
          >
            <Tag className="size-3.5 text-chart-2" />
            <span>Tags</span>
            <Badge variant="secondary" className="px-1 py-0 text-[10px]">
              0
            </Badge>
          </button>
        </div>

        <div
          className={cn(
            "ml-auto text-xs tabular-nums text-muted-foreground transition-colors",
            isNearLimit && "font-medium text-destructive"
          )}
        >
          {value.length} / {MAX_CAPTION_LENGTH}
        </div>
      </div>
    </div>
  );
}
