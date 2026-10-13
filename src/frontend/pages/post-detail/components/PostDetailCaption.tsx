import { useLayoutEffect, useRef, useState } from "react";

const hasUnseenText = (el: HTMLDivElement) =>
  el.scrollHeight - el.scrollTop - el.clientHeight > 1;

export function PostDetailCaption({ text }: { text: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [faded, setFaded] = useState(false);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const check = () => setFaded(hasUnseenText(el));
    check();
    window.addEventListener("resize", check);
    return () => window.removeEventListener("resize", check);
  }, [text]);

  return (
    <div className="relative">
      <div
        ref={ref}
        onScroll={e => setFaded(hasUnseenText(e.currentTarget))}
        className="px-4 py-4 scrollbar-none md:max-h-40 md:overflow-y-auto"
      >
        <p className="text-sm whitespace-pre-wrap wrap-break-word">{text}</p>
      </div>
      {faded && (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 bottom-0 h-7.5 bg-linear-to-b from-transparent to-card"
        />
      )}
    </div>
  );
}
