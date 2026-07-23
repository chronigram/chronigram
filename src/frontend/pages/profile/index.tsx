import { Route } from "react-router";

import { ProtectedRoute } from "@/frontend/components/auth/ProtectedRoute";

import { ProfilePage } from "./ProfilePage";

export const profileRoutes = (
  <Route path="/u/:username" element={<ProtectedRoute />}>
    <Route index element={<ProfilePage />} />
  </Route>
);
