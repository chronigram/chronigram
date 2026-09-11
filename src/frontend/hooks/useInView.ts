import { useCallback, useRef, useState, type RefCallback } from "react";

export function useInView<T extends Element>(): [
  RefCallback<T>,
  boolean,
  () => T | null
] {
  const [inView, setInView] = useState(false);
  const nodeRef = useRef<T | null>(null);

  const ref = useCallback((node: T | null) => {
    nodeRef.current = node;
    if (!node) return;
    const observer = new IntersectionObserver(entries => {
      setInView(entries[0]?.isIntersecting ?? false);
    });
    observer.observe(node);
    return () => {
      observer.disconnect();
      nodeRef.current = null;
    };
  }, []);

  const getNode = useCallback(() => nodeRef.current, []);

  return [ref, inView, getNode];
}
