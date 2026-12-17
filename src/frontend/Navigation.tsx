import { BrowserRouter, Routes, useLocation } from "react-router";

import { CrashScreen } from "@/frontend/components/error/CrashScreen";
import { ErrorBoundary } from "@/frontend/components/error/ErrorBoundary";
import { Layout } from "@/frontend/components/layout/Layout";
import { ThemeColorSync } from "@/frontend/components/pwa/ThemeColorSync";
import { ScrollManager } from "@/frontend/components/scroll-manager/ScrollManager";
import { acceptInviteRoutes } from "@/frontend/pages/accept-invite";
import { createPostRoutes } from "@/frontend/pages/create-post";
import { homeRoutes } from "@/frontend/pages/home";
import { immersiveRoutes } from "@/frontend/pages/immersive";
import { notFoundRoutes } from "@/frontend/pages/not-found";
import { postDetailRoutes } from "@/frontend/pages/post-detail";
import { profileRoutes } from "@/frontend/pages/profile";
import { searchRoutes } from "@/frontend/pages/search";
import { settingsRoutes } from "@/frontend/pages/settings";
import { setupRoutes } from "@/frontend/pages/setup";
import { signInRoutes } from "@/frontend/pages/sign-in";

function NavigationContent() {
  const location = useLocation();

  return (
    <Layout>
      <ErrorBoundary
        resetKeys={[location.pathname]}
        fallback={e => <CrashScreen error={e} />}
      >
        <Routes>
          {homeRoutes}
          {signInRoutes}
          {acceptInviteRoutes}
          {setupRoutes}
          {createPostRoutes}
          {profileRoutes}
          {postDetailRoutes}
          {searchRoutes}
          {settingsRoutes}
          {immersiveRoutes}
          {notFoundRoutes}
        </Routes>
      </ErrorBoundary>
    </Layout>
  );
}

export function Navigation() {
  return (
    <BrowserRouter>
      <ScrollManager />
      <ThemeColorSync />
      <NavigationContent />
    </BrowserRouter>
  );
}
