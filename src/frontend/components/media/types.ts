import type { ComponentProps } from "react";

import type { Link } from "react-router";

import type { MediaView } from "@/backend/modules/media/model";
import type { PostView } from "@/backend/modules/posts/model";
import type { LetterboxStyle, MediaVariant } from "@/shared/media";

export type MediaImageProps = {
  media: MediaView;
  variant?: MediaVariant;
  alt: string;
  sizes?: string;
  className?: string;
  fit?: "cover" | "contain";
  letterbox?: LetterboxStyle;
};

export type PostCoverShape = "square" | "natural";

export type PostCoverProps = Omit<
  ComponentProps<typeof Link>,
  "children" | "to"
> & {
  post: Pick<PostView, "id" | "caption" | "cover" | "mediaCount">;
  shape: PostCoverShape;
  variant?: MediaVariant;
  letterbox?: LetterboxStyle;
};
