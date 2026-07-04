import { t } from "elysia";
import type { Static, TSchema } from "elysia";

// Paginated response contract
// Reused by every list endpoint so pagination metadata is consistent
export const paginatedSchema = <T extends TSchema>(item: T) =>
  t.Object({
    items: t.Array(item),
    total: t.Number(),
    nextCursor: t.Optional(t.String())
  });

export type Paginated<T> = {
  items: T[];
  total: number;
  nextCursor?: string;
};

// services call this to assemble a paginated response
export const paginated = <T>(
  items: T[],
  opts: { total: number; nextCursor?: string }
): Paginated<T> => ({
  items,
  total: opts.total,
  ...(opts.nextCursor ? { nextCursor: opts.nextCursor } : {})
});

// Error response contract
// Reused by every failing endpoint + the global onError hook
export const violationSchema = t.Object({
  field: t.String(),
  message: t.String()
});
export type Violation = Static<typeof violationSchema>;

export const errorSchema = t.Object({
  code: t.String(),
  message: t.String(),
  violations: t.Optional(t.Array(violationSchema)),
  traceId: t.Optional(t.String()),
  timestamp: t.Optional(t.String())
});
export type ApiError = Static<typeof errorSchema>;

// Build an error body. Return it from a route via status(code, apiError(...))
// onError uses it only for 422/500
export const apiError = (
  code: string,
  message: string,
  extra?: Partial<Pick<ApiError, "violations" | "traceId" | "timestamp">>
): ApiError => ({
  code,
  message,
  ...extra
});
