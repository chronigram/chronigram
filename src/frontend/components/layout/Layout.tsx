import type { ReactNode } from "react";

import { BottomNavigation } from "@/frontend/components/bottom-navigation/BottomNavigation";
import { CrashBanner } from "@/frontend/components/error/CrashBanner";
import { UploadOverlay } from "@/frontend/components/upload-manager/UploadOverlay";

export function Layout({ children }: { children: ReactNode }) {
  return (
    <>
      <main className="flex min-h-svh flex-col pb-[calc(6rem+env(safe-area-inset-bottom))]">
        {children}
      </main>
      <div className="pointer-events-none fixed inset-x-0 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-50 mx-auto flex w-[calc(100%-2.5rem)] max-w-md flex-col-reverse items-center gap-2">
        <BottomNavigation />
        <UploadOverlay />
        <CrashBanner />
      </div>
    </>
  );
}
