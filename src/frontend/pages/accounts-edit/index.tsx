import { Route } from "react-router";

import { ProtectedRoute } from "@/frontend/components/auth/ProtectedRoute";

import { EditProfilePage } from "./EditProfilePage";

export const editRoutes = (
  <Route path="/accounts/edit" element={<ProtectedRoute />}>
    <Route index element={<EditProfilePage />} />
  </Route>
);
