import type { ReactNode } from "react";

export function Layout({ children }: { children: ReactNode }) {
  return (
    <main className="flex min-h-svh items-center justify-center p-4">
      {children}
    </main>
  );
}
