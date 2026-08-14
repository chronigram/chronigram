import type { ReactNode } from "react";

import { cn } from "@/frontend/lib/utils";

export type PageLayoutProps = {
  children: ReactNode;
  header?: ReactNode;
  centered?: boolean;
  className?: string;
};

export function PageLayout({
  children,
  header,
  centered = false,
  className
}: PageLayoutProps) {
  return (
    <div
      className={cn(
        "mx-auto flex w-full max-w-5xl flex-1 flex-col",
        centered && "justify-center",
        className
      )}
    >
      {header && (
        <header className="sticky top-0 z-40 border-b bg-background/90 backdrop-blur">
          {header}
        </header>
      )}
      <div className={cn(header ? "py-6" : "py-12", "w-full px-4")}>
        {children}
      </div>
    </div>
  );
}
