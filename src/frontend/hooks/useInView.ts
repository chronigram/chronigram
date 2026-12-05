import { useCallback, useRef, useState, type RefCallback } from "react";

export type InViewOptions = {
  root?: Element | null;
  rootMargin?: string;
};

export function useInView<T extends Element>(
  options?: InViewOptions
): [RefCallback<T>, boolean, () => T | null] {
  const [inView, setInView] = useState(false);
  const nodeRef = useRef<T | null>(null);
  const root = options?.root ?? null;
  const rootMargin = options?.rootMargin;

  const ref = useCallback(
    (node: T | null) => {
      nodeRef.current = node;
      if (!node) {
        setInView(false);
        return;
      }
      const handleEntries: IntersectionObserverCallback = entries => {
        setInView(entries[0]?.isIntersecting ?? false);
      };
      const observer =
        root === null && rootMargin === undefined
          ? new IntersectionObserver(handleEntries)
          : new IntersectionObserver(handleEntries, { root, rootMargin });
      observer.observe(node);
      return () => {
        observer.disconnect();
        nodeRef.current = null;
        setInView(false);
      };
    },
    [root, rootMargin]
  );

  const getNode = useCallback(() => nodeRef.current, []);

  return [ref, inView, getNode];
}
