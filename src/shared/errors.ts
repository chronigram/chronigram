export const ErrorCode = {
  VALIDATION_FAILED: "validation_failed", // 400/422
  NOT_FOUND: "not_found", // 404
  UNAUTHORIZED: "unauthorized", // 401
  FORBIDDEN: "forbidden", // 403
  CONFLICT: "conflict", // 409  (duplicate)
  RATE_LIMITED: "rate_limited", // 429
  INTERNAL: "internal" // 500
} as const;
export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];
