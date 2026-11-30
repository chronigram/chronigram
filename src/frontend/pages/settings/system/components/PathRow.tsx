import { useEffect, useRef, useState } from "react";

import { Check, Copy } from "lucide-react";

import { Button } from "@/frontend/components/ui/button";
import { copyToClipboard } from "@/frontend/lib/clipboard";

type PathRowProps = {
  label: string;
  value: string;
};

export function PathRow({ label, value }: PathRowProps) {
  const [copied, setCopied] = useState(false);
  const timeout = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timeout.current) clearTimeout(timeout.current);
    },
    []
  );

  async function handleCopy() {
    if (!(await copyToClipboard(value))) return;
    setCopied(true);
    if (timeout.current) clearTimeout(timeout.current);
    timeout.current = setTimeout(() => setCopied(false), 1500);
  }

  return (
    <div className="flex min-h-11 items-center gap-2.5 py-2.5 pr-2.5 pl-4">
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-xs text-muted-foreground">{label}</span>
        <span className="truncate font-mono text-xs" title={value}>
          {value}
        </span>
      </div>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label={`Copy ${label}`}
        onClick={handleCopy}
        className={copied ? "text-emerald-600" : "text-muted-foreground"}
      >
        {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
      </Button>
    </div>
  );
}
