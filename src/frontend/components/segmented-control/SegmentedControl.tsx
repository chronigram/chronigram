import * as React from "react";

import { cn } from "cn";
import { ToggleGroup as ToggleGroupPrimitive } from "radix-ui";

export type SegmentedControlVariant = "dock" | "overlay" | "dark";

const CONTAINER_VARIANTS: Record<SegmentedControlVariant, string> = {
  dock: "inline-flex w-fit items-center gap-0.5 rounded-full bg-muted p-[3px] @max-[430px]:w-full",
  overlay:
    "mx-auto flex w-fit max-w-[calc(100%-1.25rem)] flex-wrap items-center justify-center gap-0.5 rounded-full border border-border/60 bg-background/72 p-1 shadow-sm backdrop-blur-[10px]",
  dark: "inline-flex items-center rounded-2xl border border-white/10 bg-black/60 p-1 text-xs shadow-xs backdrop-blur-md"
};

const ITEM_BASE_CLASS =
  "inline-flex cursor-pointer items-center justify-center gap-1.5 font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50";

const ITEM_VARIANTS: Record<SegmentedControlVariant, string> = {
  dock: "rounded-full px-3 py-[5px] text-xs text-muted-foreground hover:text-foreground data-[state=on]:bg-background data-[state=on]:text-foreground data-[state=on]:shadow-sm @max-[430px]:flex-1 @max-[430px]:justify-center",
  overlay:
    "rounded-full px-2 py-1 text-[11px] text-muted-foreground hover:text-foreground data-[state=on]:bg-background data-[state=on]:text-foreground data-[state=on]:shadow-[0_1px_3px_rgb(0_0_0/0.1)]",
  dark: "rounded-xl px-2.5 py-1 text-xs sm:px-3 text-neutral-400 hover:bg-transparent hover:text-white data-[state=on]:bg-neutral-700 data-[state=on]:text-white data-[state=on]:shadow-xs data-[state=on]:hover:bg-neutral-700"
};

export function nextSegmentValue(next: string): string | null {
  return next === "" ? null : next;
}

const SegmentedControlContext =
  React.createContext<SegmentedControlVariant>("dock");

type ToggleGroupSingleProps = Extract<
  React.ComponentProps<typeof ToggleGroupPrimitive.Root>,
  { type: "single" }
>;

export type SegmentedControlProps = Omit<
  ToggleGroupSingleProps,
  "type" | "value" | "onValueChange"
> & {
  value: string;
  onValueChange: (value: string) => void;
  variant?: SegmentedControlVariant;
};

export function SegmentedControl({
  className,
  value,
  onValueChange,
  variant = "dock",
  children,
  ...props
}: SegmentedControlProps) {
  const handleValueChange = (next: string) => {
    const resolved = nextSegmentValue(next);
    if (resolved !== null) {
      onValueChange(resolved);
    }
  };

  return (
    <SegmentedControlContext.Provider value={variant}>
      <ToggleGroupPrimitive.Root
        type="single"
        value={value}
        onValueChange={handleValueChange}
        data-slot="segmented-control"
        className={cn(CONTAINER_VARIANTS[variant], className)}
        {...props}
      >
        {children}
      </ToggleGroupPrimitive.Root>
    </SegmentedControlContext.Provider>
  );
}

export type SegmentedControlItemProps = React.ComponentProps<
  typeof ToggleGroupPrimitive.Item
>;

export function SegmentedControlItem({
  className,
  ...props
}: SegmentedControlItemProps) {
  const variant = React.useContext(SegmentedControlContext);

  return (
    <ToggleGroupPrimitive.Item
      data-slot="segmented-control-item"
      className={cn(ITEM_BASE_CLASS, ITEM_VARIANTS[variant], className)}
      {...props}
    />
  );
}
