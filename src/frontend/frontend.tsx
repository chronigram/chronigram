import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider } from "next-themes";

import { queryClient } from "./api/query-client";
import { CrashScreen } from "./components/error/CrashScreen";
import { ErrorBoundary } from "./components/error/ErrorBoundary";
import { TooltipProvider } from "./components/ui/tooltip";
import { startUploadSessionGuard } from "./components/upload-manager/queue/session-guard";
import { startGlobalErrorReporting } from "./lib/global-errors";

import "./index.css";
import { Navigation } from "./Navigation";

startUploadSessionGuard();
startGlobalErrorReporting();

const elem = document.getElementById("root")!;
const app = (
  <StrictMode>
    <ErrorBoundary fallback={e => <CrashScreen error={e} full />}>
      <ThemeProvider
        attribute="class"
        defaultTheme="light"
        enableSystem
        disableTransitionOnChange
      >
        <QueryClientProvider client={queryClient}>
          <TooltipProvider>
            <Navigation />
          </TooltipProvider>
        </QueryClientProvider>
      </ThemeProvider>
    </ErrorBoundary>
  </StrictMode>
);

// https://bun.com/docs/bundling/hot-reloading#import-meta-hot-data
(import.meta.hot.data.root ??= createRoot(elem)).render(app);
