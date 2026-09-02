import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { QueryClientProvider } from "@tanstack/react-query";

import { queryClient } from "./api/query-client";
import { startUploadSessionGuard } from "./components/upload-manager/session-guard";
import { Navigation } from "./Navigation";

import "./index.css";

startUploadSessionGuard();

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
