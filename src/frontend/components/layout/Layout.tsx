import type { ReactNode } from "react";

import { BottomNavigation } from "@/frontend/components/bottom-navigation/BottomNavigation";
import { UploadOverlay } from "@/frontend/components/upload-manager/UploadOverlay";

export function Layout({ children }: { children: ReactNode }) {
  return (
    <>
      <main className="flex min-h-svh flex-col pb-24">{children}</main>
      <UploadOverlay />
      <BottomNavigation />
    </>
  );
}
