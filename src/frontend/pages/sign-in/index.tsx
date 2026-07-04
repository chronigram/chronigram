import { Route } from "react-router";

import { AuthenticationRoute } from "@/frontend/components/auth/AuthenticationRoute";

import { SignInPage } from "./SignInPage";

export const signInRoutes = (
  <Route path="/sign-in" element={<AuthenticationRoute />}>
    <Route index element={<SignInPage />} />
  </Route>
);
