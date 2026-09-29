import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider } from "next-themes";

import { queryClient } from "./api/query-client";
import { startUploadSessionGuard } from "./components/upload-manager/session-guard";
import { Navigation } from "./Navigation";

import "./index.css";

startUploadSessionGuard();

const elem = document.getElementById("root")!;
const app = (
  <StrictMode>
    <ThemeProvider
      attribute="class"
      defaultTheme="light"
      enableSystem
      disableTransitionOnChange
    >
      <QueryClientProvider client={queryClient}>
        <Navigation />
      </QueryClientProvider>
    </ThemeProvider>
  </StrictMode>
);

// https://bun.com/docs/bundling/hot-reloading#import-meta-hot-data
(import.meta.hot.data.root ??= createRoot(elem)).render(app);
