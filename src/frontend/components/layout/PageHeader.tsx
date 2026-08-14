import type { ReactNode } from "react";

import { ArrowLeft } from "lucide-react";
import { type To, useNavigate } from "react-router";

import { Button } from "@/frontend/components/ui/button";
import { cn } from "@/frontend/lib/utils";

import { executeBackNavigation } from "./back-navigation";

export type PageHeaderProps = {
  title: ReactNode;
  leading?: ReactNode;
  trailing?: ReactNode;
  showBackButton?: boolean;
  onBack?: () => void;
  backFallback?: To;
  className?: string;
};

export function PageHeader({
  title,
  leading,
  trailing,
  showBackButton = false,
  onBack,
  backFallback = "/",
  className
}: PageHeaderProps) {
  const navigate = useNavigate();

  function handleBack() {
    executeBackNavigation({
      navigate,
      historyState: window.history.state,
      backFallback,
      onBack
    });
  }

  return (
    <div className={cn("flex min-h-14 items-center gap-3 px-4", className)}>
      {showBackButton && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Back"
          onClick={handleBack}
        >
          <ArrowLeft aria-hidden="true" />
        </Button>
      )}
      {leading}
      <h1 className="min-w-0 truncate text-lg font-semibold tracking-tight">
        {title}
      </h1>
      {trailing && <div className="ml-auto flex items-center">{trailing}</div>}
    </div>
  );
}
