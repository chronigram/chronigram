import { userIsAdmin } from "@/frontend/api/auth";
import { useUser } from "@/frontend/api/users/query/useUser";
import { PageHeader } from "@/frontend/components/layout/PageHeader";
import { PageLayout } from "@/frontend/components/layout/PageLayout";

import { AccountCard } from "./components/AccountCard";
import { CommunityCard } from "./components/CommunityCard";
import { PreferencesCard } from "./components/PreferencesCard";
import { SignOutSection } from "./components/SignOutSection";

export function SettingsPage() {
  const { data: user } = useUser();

  return (
    <PageLayout header={<PageHeader title="Settings" />}>
      <section className="flex w-full flex-col gap-5">
        <AccountCard />
        {userIsAdmin(user) && <CommunityCard />}
        <PreferencesCard />
        <SignOutSection />
      </section>
    </PageLayout>
  );
}
