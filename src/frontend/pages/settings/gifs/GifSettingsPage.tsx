import { useAdminGifSettings } from "@/frontend/api/gifs/query/useAdminGifSettings";
import { PageHeader } from "@/frontend/components/layout/PageHeader";
import { PageLayout } from "@/frontend/components/layout/PageLayout";
import { Button } from "@/frontend/components/ui/button";
import { Card, CardContent } from "@/frontend/components/ui/card";
import { Skeleton } from "@/frontend/components/ui/skeleton";
import { apiErrorMessage } from "@/frontend/lib/api-error";

import { GifSettingsForm } from "./components/GifSettingsForm";

export function GifSettingsPage() {
  const settings = useAdminGifSettings();

  return (
    <PageLayout
      header={
        <PageHeader
          title="GIF picker"
          showBackButton
          backFallback="/settings"
        />
      }
    >
      {settings.isPending ? (
        <GifSettingsSkeleton />
      ) : settings.isError && !settings.data ? (
        <Card className="items-center gap-3 px-4 py-6 text-center">
          <p className="text-sm text-muted-foreground">
            {apiErrorMessage(
              settings.error,
              "Couldn't load GIF picker settings."
            )}
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void settings.refetch()}
          >
            Retry
          </Button>
        </Card>
      ) : settings.data ? (
        <GifSettingsForm settings={settings.data} />
      ) : null}
    </PageLayout>
  );
}

function GifSettingsSkeleton() {
  return (
    <div className="flex flex-col gap-5">
      <Card>
        <CardContent className="flex flex-col gap-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex flex-col gap-2">
              <Skeleton className="h-3.5 w-32" />
              <Skeleton className="h-3 w-48" />
            </div>
            <Skeleton className="h-5 w-8 rounded-full" />
          </div>
          <Skeleton className="h-10 w-full rounded-2xl" />
          <Skeleton className="h-10 w-full rounded-2xl" />
        </CardContent>
      </Card>
      <Card>
        <CardContent className="flex flex-col gap-4">
          <Skeleton className="h-3.5 w-20" />
          <Skeleton className="h-10 w-full rounded-2xl" />
          <Skeleton className="h-10 w-full rounded-2xl" />
        </CardContent>
      </Card>
    </div>
  );
}
