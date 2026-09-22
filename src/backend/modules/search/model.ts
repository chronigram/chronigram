import { z } from "zod";

export const SearchQuerySchema = z.object({
  q: z.string().trim().max(100).optional()
});
export type SearchQuery = z.infer<typeof SearchQuerySchema>;
