import { BrowserRouter, Routes } from "react-router";

import { Layout } from "@/frontend/components/layout/Layout";
import { ScrollManager } from "@/frontend/components/scroll-manager/ScrollManager";
import { acceptInviteRoutes } from "@/frontend/pages/accept-invite";
import { editRoutes } from "@/frontend/pages/accounts-edit";
import { createPostRoutes } from "@/frontend/pages/create-post";
import { homeRoutes } from "@/frontend/pages/home";
import { notFoundRoutes } from "@/frontend/pages/not-found";
import { postDetailRoutes } from "@/frontend/pages/post-detail";
import { profileRoutes } from "@/frontend/pages/profile";
import { searchRoutes } from "@/frontend/pages/search";
import { settingsRoutes } from "@/frontend/pages/settings";
import { setupRoutes } from "@/frontend/pages/setup";
import { signInRoutes } from "@/frontend/pages/sign-in";

export function Navigation() {
  return (
    <BrowserRouter>
      <ScrollManager />
      <Layout>
        <Routes>
          {homeRoutes}
          {signInRoutes}
          {acceptInviteRoutes}
          {setupRoutes}
          {editRoutes}
          {createPostRoutes}
          {profileRoutes}
          {postDetailRoutes}
          {searchRoutes}
          {settingsRoutes}
          {notFoundRoutes}
        </Routes>
      </Layout>
    </BrowserRouter>
  );
}
