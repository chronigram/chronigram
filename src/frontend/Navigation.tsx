import { BrowserRouter, Routes } from "react-router";

import { Layout } from "@/frontend/components/layout/Layout";
import { homeRoutes } from "@/frontend/pages/home";
import { notFoundRoutes } from "@/frontend/pages/not-found";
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
          {notFoundRoutes}
        </Routes>
      </Layout>
    </BrowserRouter>
  );
}
