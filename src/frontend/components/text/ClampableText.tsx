import { useLayoutEffect, useRef, useState } from "react";

import { cn } from "cn";

export type ClampableTextProps = {
  text: string;
  lines?: 2 | 3 | 4 | 5 | 6;
  align?: "start" | "center";
  className?: string;
  textClassName?: string;
};

const LINE_CLAMP_CLASSES: Record<
  NonNullable<ClampableTextProps["lines"]>,
  string
> = {
  2: "line-clamp-2",
  3: "line-clamp-3",
  4: "line-clamp-4",
  5: "line-clamp-5",
  6: "line-clamp-6"
};

const ALIGN_CLASSES: Record<
  NonNullable<ClampableTextProps["align"]>,
  string
> = {
  start: "self-start",
  center: "self-center"
};

export function ClampableText({
  text,
  lines = 3,
  align = "start",
  className,
  textClassName
}: ClampableTextProps) {
  const [expanded, setExpanded] = useState(false);
  const [clampable, setClampable] = useState(false);
  const pRef = useRef<HTMLParagraphElement>(null);

  useLayoutEffect(() => {
    const p = pRef.current;
    if (!p) return;
    const check = () => {
      if (!expanded) {
        setClampable(p.scrollHeight > p.clientHeight + 1);
      }
    };
    check();
    window.addEventListener("resize", check);
    return () => window.removeEventListener("resize", check);
  }, [text, expanded, lines]);

  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <div className="relative">
        <p
          ref={pRef}
          className={cn(textClassName, !expanded && LINE_CLAMP_CLASSES[lines])}
        >
          {text}
        </p>
        {!expanded && clampable && (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-x-0 bottom-0 h-[30px] bg-gradient-to-b from-transparent to-background"
          />
        )}
      </div>
      {clampable && (
        <button
          type="button"
          onClick={() => setExpanded(e => !e)}
          aria-expanded={expanded}
          className={cn(
            ALIGN_CLASSES[align],
            "text-[12.5px] font-medium text-muted-foreground hover:text-foreground"
          )}
        >
          {expanded ? "Show less" : "Show more"}
        </button>
      )}
    </div>
  );
}
