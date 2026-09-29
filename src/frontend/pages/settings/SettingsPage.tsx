import { Settings, UserPlus, Users } from "lucide-react";
import { Link } from "react-router";

import { signOut, userIsAdmin } from "@/frontend/api/auth";
import { useUser } from "@/frontend/api/users/query/useUser";
import { PageHeader } from "@/frontend/components/layout/PageHeader";
import { PageLayout } from "@/frontend/components/layout/PageLayout";
import { Button } from "@/frontend/components/ui/button";

import { AppearanceCard } from "./components/AppearanceCard";
import { LetterboxCard } from "./components/LetterboxCard";

export function SettingsPage() {
  const { data: user } = useUser();

  return (
    <PageLayout header={<PageHeader title="Settings" />}>
      <section className="flex w-full flex-col items-center gap-6 text-center">
        <div className="flex size-14 items-center justify-center rounded-2xl bg-primary/10 text-primary">
          <Settings aria-hidden="true" className="size-6" />
        </div>
        {userIsAdmin(user) && (
          <Link
            to="admin/members"
            className="flex w-full items-center gap-3 rounded-lg border p-4 text-left transition-colors hover:bg-muted/50"
          >
            <Users aria-hidden="true" className="size-5 text-primary" />
            <span>
              <span className="block text-sm font-medium">Members</span>
              <span className="block text-xs text-muted-foreground">
                Manage roles and reset passwords
              </span>
            </span>
          </Link>
        )}
        {userIsAdmin(user) && (
          <Link
            to="admin/invites"
            className="flex w-full items-center gap-3 rounded-lg border p-4 text-left transition-colors hover:bg-muted/50"
          >
            <UserPlus aria-hidden="true" className="size-5 text-primary" />
            <span>
              <span className="block text-sm font-medium">Invites</span>
              <span className="block text-xs text-muted-foreground">
                Add family and friends to this timeline
              </span>
            </span>
          </Link>
        )}
        <LetterboxCard />
        <AppearanceCard />
        <Button
          variant="secondary"
          className="w-full"
          onClick={() => signOut()}
        >
          Sign out
        </Button>
      </section>
    </PageLayout>
  );
}
