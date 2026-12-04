import { z } from "zod";

export { ResolveGifBodySchema } from "@/shared/gifs";
export type { ResolveGifBody } from "@/shared/gifs";

export const ResolveGifResponseSchema = z.object({ url: z.url() });
export type ResolveGifResponse = z.infer<typeof ResolveGifResponseSchema>;
