import { Route } from "react-router";

import { ProtectedRoute } from "@/frontend/components/auth/ProtectedRoute";

import { SetupPage } from "./SetupPage";

export const setupRoutes = (
  <Route path="/setup" element={<ProtectedRoute />}>
    <Route index element={<SetupPage />} />
  </Route>
);
