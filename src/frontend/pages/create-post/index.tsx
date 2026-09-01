import { Route } from "react-router";

import { ProtectedRoute } from "@/frontend/components/auth/ProtectedRoute";

import { CreatePostPage } from "./CreatePostPage";

export const createPostRoutes = (
  <Route path="/create" element={<ProtectedRoute />}>
    <Route index element={<CreatePostPage />} />
  </Route>
);
