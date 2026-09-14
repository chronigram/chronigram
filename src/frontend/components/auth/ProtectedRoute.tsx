import { Navigate, Outlet, useLocation } from "react-router";

import { useSession } from "@/frontend/api/auth";

import { shouldForceSetup } from "./setup-gate";

export function ProtectedRoute() {
  const { data: session, isPending } = useSession();
  const location = useLocation();

  if (isPending) {
    return (
      <div className="flex min-h-svh items-center justify-center text-muted-foreground">
        Loading…
      </div>
    );
  }

  if (!session) {
    return <Navigate to="/sign-in" replace state={{ from: location }} />;
  }

  if (shouldForceSetup(location.pathname, session.user)) {
    return <Navigate to="/setup" replace />;
  }

  return <Outlet />;
}
