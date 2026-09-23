import { Navigate, Outlet } from "react-router";

import { userIsAdmin } from "@/frontend/api/auth";
import { useUser } from "@/frontend/api/users/query/useUser";

export function AdminOutlet() {
  const { data: user } = useUser();

  if (!userIsAdmin(user)) {
    return <Navigate to="/" replace />;
  }

  return <Outlet />;
}
