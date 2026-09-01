import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import { startUploadSessionGuard } from "./components/upload-manager/session-guard";
import { Navigation } from "./Navigation";

import "./index.css";

startUploadSessionGuard();

// Retries are skipped for 4xx — they won't succeed without user action
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: (failureCount, error) => {
        const status =
          (error as { status?: number }).status ??
          (error as { code?: number }).code;
        if (typeof status === "number" && status >= 400 && status < 500) {
          return false;
        }
        return failureCount < 1;
      }
    }
  }
});

const elem = document.getElementById("root")!;
const app = (
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <Navigation />
    </QueryClientProvider>
  </StrictMode>
);

// https://bun.com/docs/bundling/hot-reloading#import-meta-hot-data
(import.meta.hot.data.root ??= createRoot(elem)).render(app);
