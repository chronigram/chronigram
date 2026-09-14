import { Route } from "react-router";

import { AcceptInvitePage } from "./AcceptInvitePage";

export const acceptInviteRoutes = (
  <Route path="/accept-invite">
    <Route index element={<AcceptInvitePage />} />
  </Route>
);
