import { BrowserRouter, Routes } from "react-router";

import { Layout } from "@/frontend/components/layout/Layout";
import { editRoutes } from "@/frontend/pages/accounts-edit";
import { homeRoutes } from "@/frontend/pages/home";
import { notFoundRoutes } from "@/frontend/pages/not-found";
import { profileRoutes } from "@/frontend/pages/profile";
import { setupRoutes } from "@/frontend/pages/setup";
import { signInRoutes } from "@/frontend/pages/sign-in";

export function Navigation() {
  return (
    <BrowserRouter>
      <Layout>
        <Routes>
          {homeRoutes}
          {signInRoutes}
          {setupRoutes}
          {editRoutes}
          {profileRoutes}
          {notFoundRoutes}
        </Routes>
      </Layout>
    </BrowserRouter>
  );
}
