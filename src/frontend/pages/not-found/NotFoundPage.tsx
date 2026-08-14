import { PageLayout } from "@/frontend/components/layout/PageLayout";

export function NotFoundPage() {
  return (
    <PageLayout centered className="max-w-md">
      <div className="text-center">
        <h1 className="text-6xl font-bold">404</h1>
        <p className="text-muted-foreground">Page not found</p>
      </div>
    </PageLayout>
  );
}
