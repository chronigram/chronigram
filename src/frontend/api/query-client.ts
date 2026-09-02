import { QueryClient } from "@tanstack/react-query";

// Retries are skipped for 4xx — they won't succeed without user action
export const queryClient = new QueryClient({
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
