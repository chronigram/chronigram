import { useCallback, useState, type RefCallback } from "react";

export function useInView<T extends Element>(): [RefCallback<T>, boolean] {
  const [inView, setInView] = useState(false);

  const ref = useCallback((node: T | null) => {
    if (!node) return;
    const observer = new IntersectionObserver(entries => {
      setInView(entries[0]?.isIntersecting ?? false);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  return [ref, inView];
}
