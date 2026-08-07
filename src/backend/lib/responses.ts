import { z } from "zod";

export const paginatedSchema = <T extends z.ZodType>(item: T) =>
  z.object({
    items: z.array(item),
    total: z.number(),
    nextCursor: z.string().optional()
  });

export type Paginated<T> = {
  items: T[];
  total: number;
  nextCursor?: string;
};

export const paginated = <T>(
  items: T[],
  opts: { total: number; nextCursor?: string }
): Paginated<T> => ({
  items,
  total: opts.total,
  ...(opts.nextCursor ? { nextCursor: opts.nextCursor } : {})
});

export const violationSchema = z.object({
  field: z.string(),
  message: z.string()
});
export type Violation = z.infer<typeof violationSchema>;

export const errorSchema = z.object({
  code: z.string(),
  message: z.string(),
  violations: z.array(violationSchema).optional(),
  traceId: z.string().optional(),
  timestamp: z.string().optional()
});
export type ApiError = z.infer<typeof errorSchema>;

export const apiError = (
  code: string,
  message: string,
  extra?: Partial<Pick<ApiError, "violations" | "traceId" | "timestamp">>
): ApiError => ({ code, message, ...extra });
