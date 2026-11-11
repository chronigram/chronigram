export const ErrorCode = {
  VALIDATION_FAILED: "validation_failed", // 400/422
  NOT_FOUND: "not_found", // 404
  UNAUTHORIZED: "unauthorized", // 401
  FORBIDDEN: "forbidden", // 403
  CONFLICT: "conflict", // 409  (duplicate)
  UPLOAD_OWNER_MISMATCH: "upload_owner_mismatch", // 409
  RATE_LIMITED: "rate_limited", // 429
  INTERNAL: "internal", // 500
  PAYLOAD_TOO_LARGE: "payload_too_large", // 413
  UNSUPPORTED_MEDIA: "unsupported_media" // 415
} as const;
export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];
