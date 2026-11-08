import { Route } from "react-router";

import { ProtectedRoute } from "@/frontend/components/auth/ProtectedRoute";

import { ImmersivePage } from "./ImmersivePage";

export const immersiveRoutes = (
  <Route path="/immersive" element={<ProtectedRoute />}>
    <Route index element={<ImmersivePage />} />
  </Route>
);
