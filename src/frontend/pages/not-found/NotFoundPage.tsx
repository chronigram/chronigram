import { Link } from "react-router";

import { PageLayout } from "@/frontend/components/layout/PageLayout";
import { Button } from "@/frontend/components/ui/button";

export function NotFoundPage() {
  return (
    <PageLayout centered>
      <div className="text-center">
        <h1 className="text-6xl font-bold">404</h1>
        <p className="text-muted-foreground">Page not found</p>
        <Button asChild variant="secondary" size="sm" className="mt-4">
          <Link to="/">Go home</Link>
        </Button>
      </div>
    </PageLayout>
  );
}
