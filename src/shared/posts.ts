import { z } from "zod";

export const MAX_MEDIA_PER_POST = 10;
export const POST_MEDIA_MESSAGE = "A post needs 1–10 photos";

export const MAX_CAPTION_LENGTH = 2200;
export const CAPTION_MESSAGE = `Captions are limited to ${MAX_CAPTION_LENGTH} characters`;

export const captionSchema = z
  .string()
  .max(MAX_CAPTION_LENGTH, CAPTION_MESSAGE);
