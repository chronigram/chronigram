import { useState } from "react";

import { cn } from "cn";
import { CircleAlert, RefreshCw } from "lucide-react";

import { useRefreshSystem } from "@/frontend/api/system/mutation/useRefreshSystem";
import { useSystemInfo } from "@/frontend/api/system/query/useSystemInfo";
import { PageHeader } from "@/frontend/components/layout/PageHeader";
import { PageLayout } from "@/frontend/components/layout/PageLayout";
import { Button } from "@/frontend/components/ui/button";
import { Card } from "@/frontend/components/ui/card";
import { Skeleton } from "@/frontend/components/ui/skeleton";
import { apiErrorMessage } from "@/frontend/lib/api-error";

import { HostSection } from "./components/HostSection";
import { ProcessSection } from "./components/ProcessSection";
import { StorageSection } from "./components/StorageSection";

export function SystemPage() {
  const system = useSystemInfo();
  const refreshSystem = useRefreshSystem();
  const [refreshing, setRefreshing] = useState(false);
  const hasStaleData = system.isError && system.data != null;

  async function handleRefresh() {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await system.refetch();
    } finally {
      setRefreshing(false);
    }
  }

  return (
    <PageLayout
      header={
        <PageHeader
          title="System"
          showBackButton
          backFallback="/settings"
          trailing={
            <div className="flex items-center gap-1.5">
              <span
                className="inline-flex items-center gap-1.5 text-xs whitespace-nowrap text-muted-foreground"
                aria-label={
                  system.isError
                    ? "Live updates failing, showing the last successful reading"
                    : "Updates every 5 seconds"
                }
                title={
                  system.isError
                    ? "Live updates failing"
                    : "Updates every 5 seconds"
                }
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "size-1.5 rounded-full",
                    system.isError ? "bg-amber-500" : "bg-emerald-500"
                  )}
                />
                5s
              </span>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Refresh system info"
                onClick={handleRefresh}
                disabled={refreshing}
              >
                <RefreshCw
                  aria-hidden="true"
                  className={cn("size-4", refreshing && "animate-spin")}
                />
              </Button>
            </div>
          }
        />
      }
    >
      {system.isPending ? (
        <SystemSkeleton />
      ) : system.isError && !system.data ? (
        <Card className="items-center gap-3 px-4 py-6 text-center">
          <p className="text-sm text-muted-foreground">
            {apiErrorMessage(system.error, "Couldn't load system information.")}
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleRefresh}
            disabled={refreshing}
          >
            Retry
          </Button>
        </Card>
      ) : system.data ? (
        <div className="flex w-full flex-col gap-5">
          {hasStaleData && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive"
            >
              <CircleAlert
                aria-hidden="true"
                className="mt-0.5 size-4 shrink-0"
              />
              <div className="min-w-0 space-y-0.5">
                <p>
                  {apiErrorMessage(
                    system.error,
                    "Couldn't refresh system information."
                  )}
                </p>
                <p className="text-muted-foreground">
                  Showing the last successful reading.
                </p>
              </div>
            </div>
          )}
          <HostSection host={system.data.host} />
          <ProcessSection process={system.data.process} />
          <StorageSection
            storage={system.data.storage}
            rescanning={refreshSystem.isPending}
            rescanError={
              refreshSystem.error
                ? apiErrorMessage(
                    refreshSystem.error,
                    "Couldn't rescan storage."
                  )
                : null
            }
            onRescan={() => refreshSystem.mutate(["storage"])}
          />
        </div>
      ) : null}
    </PageLayout>
  );
}

function SystemSkeleton() {
  return (
    <div className="flex w-full flex-col gap-5">
      <SectionSkeleton rows={5} />
      <SectionSkeleton rows={3} />
      <SectionSkeleton rows={4} />
    </div>
  );
}

function SectionSkeleton({ rows }: { rows: number }) {
  return (
    <div className="flex flex-col gap-2">
      <div className="px-1">
        <Skeleton className="h-3 w-20" />
      </div>
      <Card className="gap-0 py-0 overflow-hidden divide-y divide-border">
        {Array.from({ length: rows }, (_, index) => (
          <div
            key={index}
            className="flex min-h-11 items-center justify-between gap-3 px-4 py-3"
          >
            <Skeleton className="h-3.5 w-20" />
            <Skeleton className="h-3.5 w-28" />
          </div>
        ))}
      </Card>
    </div>
  );
}
