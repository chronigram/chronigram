import { Navigate, Outlet, useLocation } from "react-router";

import { useSession } from "@/frontend/api/auth";

export function AuthenticationRoute() {
  const { data: session, isPending } = useSession();
  const location = useLocation();
  const from = (location.state as { from?: { pathname: string } })?.from
    ?.pathname;

  if (isPending) {
    return (
      <div className="flex min-h-svh items-center justify-center text-muted-foreground">
        Loading…
      </div>
    );
  }

  if (session) {
    return <Navigate to={from ?? "/"} replace />;
  }

  return <Outlet />;
}
