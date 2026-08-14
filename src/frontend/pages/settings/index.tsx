import { Route } from "react-router";

import { ProtectedRoute } from "@/frontend/components/auth/ProtectedRoute";

import { SettingsPage } from "./SettingsPage";

export const settingsRoutes = (
  <Route path="/settings" element={<ProtectedRoute />}>
    <Route index element={<SettingsPage />} />
  </Route>
);
