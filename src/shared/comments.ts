import { z } from "zod";

export const MAX_COMMENT_LENGTH = 1000;
export const COMMENT_MESSAGE = `Comments are limited to ${MAX_COMMENT_LENGTH} characters`;

export const commentBodySchema = z
  .string()
  .trim()
  .min(1, COMMENT_MESSAGE)
  .max(MAX_COMMENT_LENGTH, COMMENT_MESSAGE);
