import { z } from "zod";

import { badRequest } from "./errors";

export type KeysetCursor = { c: number; i: string };

export function encodeKeysetCursor(createdAt: Date, id: string): string {
  const payload = JSON.stringify({
    c: Math.floor(createdAt.getTime() / 1000),
    i: id
  });
  return Buffer.from(payload, "utf8").toString("base64url");
}

export function decodeKeysetCursor(raw: string): KeysetCursor {
  try {
    const parsed = JSON.parse(
      Buffer.from(raw, "base64url").toString("utf8")
    ) as { c?: unknown; i?: unknown };
    if (
      typeof parsed.c !== "number" ||
      !Number.isInteger(parsed.c) ||
      typeof parsed.i !== "string" ||
      parsed.i.length === 0
    ) {
      throw new Error("wrong cursor shape");
    }
    return { c: parsed.c, i: parsed.i };
  } catch {
    throw badRequest("Invalid cursor");
  }
}

// Global page-size ceiling
export const MAX_PAGE_SIZE = 50;

export const paginationQuery = (opts: { maxLimit?: number } = {}) =>
  z.object({
    cursor: z.string().optional(),
    limit: z.coerce
      .number()
      .int()
      .min(1)
      .max(opts.maxLimit ?? MAX_PAGE_SIZE)
      .optional()
  });
