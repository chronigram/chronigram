export const isDevServer = import.meta.env.DEV;

export const isDemo =
  typeof process !== "undefined" && process.env.BUN_PUBLIC_DEMO === "true";

export const apiBaseURL = isDevServer ? "http://localhost:3000" : "";
