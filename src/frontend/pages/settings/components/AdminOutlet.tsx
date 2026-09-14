import { Navigate, Outlet } from "react-router";

import { useUser } from "@/frontend/api/users/query/useUser";

export function AdminOutlet() {
  const { data: user } = useUser();

  if (user?.role !== "admin") {
    return <Navigate to="/" replace />;
  }

  return <Outlet />;
}
