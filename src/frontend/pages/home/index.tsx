import { Route } from "react-router";

import { ProtectedRoute } from "@/frontend/components/auth/ProtectedRoute";

import { HomePage } from "./HomePage";

export const homeRoutes = (
  <Route path="/" element={<ProtectedRoute />}>
    <Route index element={<HomePage />} />
  </Route>
);
