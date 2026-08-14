import { Link } from "react-router";

import { signOut } from "@/frontend/api/auth";
import { useUser } from "@/frontend/api/users/query/useUser";
import { PageLayout } from "@/frontend/components/layout/PageLayout";
import { Button } from "@/frontend/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle
} from "@/frontend/components/ui/card";

export function HomePage() {
  const { data: user, isLoading } = useUser();

  return (
    <PageLayout className="max-w-md" centered>
      <div className="flex w-full flex-col gap-4">
        {user?.mustChangeCredentials && (
          <div className="rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm">
            You&rsquo;re using the default admin credentials.{" "}
            <Link to="/setup" className="font-medium underline">
              Change them now.
            </Link>
          </div>
        )}
        <Card className="w-full">
          <CardHeader>
            <CardTitle>Signed in</CardTitle>
            <CardDescription>
              Auth foundation working. Posts/feed come in a later epic.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {isLoading ? (
              <p className="text-sm text-muted-foreground">Loading…</p>
            ) : user ? (
              <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-sm">
                <dt className="text-muted-foreground">Name</dt>
                <dd>{user.name}</dd>
                <dt className="text-muted-foreground">Username</dt>
                <dd>
                  {user.username ? (
                    <Link
                      to={`/u/${user.username}`}
                      className="font-medium underline"
                    >
                      @{user.username}
                    </Link>
                  ) : (
                    <span className="text-muted-foreground">not set</span>
                  )}
                </dd>
                <dt className="text-muted-foreground">Email</dt>
                <dd>{user.email}</dd>
                <dt className="text-muted-foreground">Role</dt>
                <dd>{user.role}</dd>
                {user.bio && (
                  <>
                    <dt className="text-muted-foreground">Bio</dt>
                    <dd>{user.bio}</dd>
                  </>
                )}
              </dl>
            ) : (
              <p className="text-sm text-muted-foreground">No data.</p>
            )}
            <Button variant="secondary" onClick={() => signOut()}>
              Sign out
            </Button>
          </CardContent>
        </Card>
      </div>
    </PageLayout>
  );
}
