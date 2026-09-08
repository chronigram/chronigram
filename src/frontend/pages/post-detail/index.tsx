import { Route } from "react-router";

import { ProtectedRoute } from "@/frontend/components/auth/ProtectedRoute";

import { PostDetailPage } from "./PostDetailPage";

export const postDetailRoutes = (
  <Route path="/p/:postId" element={<ProtectedRoute />}>
    <Route index element={<PostDetailPage />} />
  </Route>
);
