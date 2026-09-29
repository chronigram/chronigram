import { DEFAULT_LETTERBOX_STYLE, type LetterboxStyle } from "@/shared/media";

export type LetterboxPlaceholderMode = "cover" | "contain" | "none";

export const LETTERBOX_LABELS = {
  transparent: "Transparent",
  blur: "Blur",
  black: "Black",
  white: "White",
  invert: "Invert"
} as const satisfies Record<LetterboxStyle, string>;

export interface LetterboxTreatment {
  frameClassName?: string;
  placeholder: LetterboxPlaceholderMode;
}

export function letterboxTreatment(
  style: LetterboxStyle = DEFAULT_LETTERBOX_STYLE
): LetterboxTreatment {
  switch (style) {
    case "black":
      return {
        frameClassName: "bg-black",
        placeholder: "none"
      };
    case "white":
      return {
        frameClassName: "bg-white",
        placeholder: "none"
      };
    case "invert":
      return {
        frameClassName: "bg-black dark:bg-white",
        placeholder: "none"
      };
    case "blur":
      return {
        placeholder: "cover"
      };
    case "transparent":
    default:
      return {
        placeholder: "contain"
      };
  }
}
