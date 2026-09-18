import { useEffect, useState } from "react";

export function useElementWidth<T extends HTMLElement>(fallbackPx: number) {
  const [element, setElement] = useState<T | null>(null);
  const [width, setWidth] = useState(fallbackPx);

  useEffect(() => {
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return;
      const next = Math.round(entry.contentRect.width);
      setWidth(prev => (prev === next ? prev : next));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [element]);

  return [setElement, width] as const;
}
