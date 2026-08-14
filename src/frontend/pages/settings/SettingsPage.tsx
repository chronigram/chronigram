import { Settings } from "lucide-react";

import { PageHeader } from "@/frontend/components/layout/PageHeader";
import { PageLayout } from "@/frontend/components/layout/PageLayout";

export function SettingsPage() {
  return (
    <PageLayout header={<PageHeader title="Settings" />} className="max-w-md">
      <section className="flex w-full flex-col items-center gap-4 text-center">
        <div className="flex size-14 items-center justify-center rounded-2xl bg-primary/10 text-primary">
          <Settings aria-hidden="true" className="size-6" />
        </div>
        <p className="text-sm text-muted-foreground">
          App settings are coming soon.
        </p>
      </section>
    </PageLayout>
  );
}
