import { Route } from "react-router";

import { ProtectedRoute } from "@/frontend/components/auth/ProtectedRoute";

import { SearchPage } from "./SearchPage";

export const searchRoutes = (
  <Route path="/search" element={<ProtectedRoute />}>
    <Route index element={<SearchPage />} />
  </Route>
);
