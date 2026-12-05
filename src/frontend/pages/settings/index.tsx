import { Navigate, Route } from "react-router";

import { ProtectedRoute } from "@/frontend/components/auth/ProtectedRoute";

import { EditProfilePage } from "./account/EditProfilePage";
import { AdminOutlet } from "./components/AdminOutlet";
import { GifSettingsPage } from "./gifs/GifSettingsPage";
import { InvitesPage } from "./invites/InvitesPage";
import { MembersPage } from "./members/MembersPage";
import { SettingsPage } from "./SettingsPage";
import { SystemPage } from "./system/SystemPage";

export const settingsRoutes = (
  <Route path="/settings" element={<ProtectedRoute />}>
    <Route index element={<SettingsPage />} />
    <Route path="account/edit" element={<EditProfilePage />} />
    <Route path="admin" element={<AdminOutlet />}>
      <Route index element={<Navigate to=".." />} />
      <Route path="invites" element={<InvitesPage />} />
      <Route path="members" element={<MembersPage />} />
      <Route path="gifs" element={<GifSettingsPage />} />
      <Route path="system" element={<SystemPage />} />
    </Route>
  </Route>
);
