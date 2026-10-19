import * as React from "react";

import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "cn";

const inputVariants = cva(
  "file:text-foreground placeholder:text-muted-foreground selection:bg-primary selection:text-primary-foreground w-full min-w-0 transition-[color,box-shadow,background-color] outline-none file:inline-flex file:h-7 file:border-0 file:bg-transparent file:text-sm file:font-medium disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive",
  {
    variants: {
      variant: {
        default:
          "dark:bg-input/30 border-input rounded-md border bg-transparent h-9 px-3 py-1 text-base md:text-sm shadow-xs focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px]",
        soft: "dark:bg-input/30 rounded-2xl border-0 bg-background h-10 px-3.5 text-sm shadow-xs focus-visible:ring-2 focus-visible:ring-primary/20 aria-invalid:ring-2 aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40",
        tonal:
          "dark:bg-muted/40 dark:hover:bg-muted/60 dark:focus:bg-input/30 rounded-2xl border-0 bg-muted/70 hover:bg-muted focus:bg-background h-10 px-3.5 text-sm shadow-xs focus-visible:ring-2 focus-visible:ring-primary/20 aria-invalid:ring-2 aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40",
        bare: "h-auto rounded-none border-0 bg-transparent px-0.5 shadow-none focus-visible:ring-0"
      }
    },
    defaultVariants: {
      variant: "default"
    }
  }
);

function Input({
  className,
  type,
  variant,
  ...props
}: React.ComponentProps<"input"> & VariantProps<typeof inputVariants>) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(inputVariants({ variant }), className)}
      {...props}
    />
  );
}

export { Input, inputVariants };
