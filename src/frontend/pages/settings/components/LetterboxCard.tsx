import { useUpdateLetterboxStyle } from "@/frontend/api/users/mutation/useUpdateLetterboxStyle";
import { useUser } from "@/frontend/api/users/query/useUser";
import { LETTERBOX_LABELS } from "@/frontend/components/media/letterbox";
import { Label } from "@/frontend/components/ui/label";
import {
  RadioGroup,
  RadioGroupItem
} from "@/frontend/components/ui/radio-group";
import {
  DEFAULT_LETTERBOX_STYLE,
  LETTERBOX_STYLES,
  letterboxStyleSchema,
  type LetterboxStyle
} from "@/shared/media";

const LETTERBOX_DETAILS = {
  transparent: "No frame background",
  blur: "Ambient blurred fill from the photo",
  black: "Always a solid black mat",
  white: "Always a solid white mat",
  invert: "Contrasting mat that follows the viewer's theme"
} as const satisfies Record<LetterboxStyle, string>;

const letterboxOptions = LETTERBOX_STYLES.map(style => ({
  value: style,
  label: LETTERBOX_LABELS[style],
  description: LETTERBOX_DETAILS[style]
}));

export function LetterboxCard() {
  const { data: user } = useUser();
  const { mutate: updateStyle, isPending } = useUpdateLetterboxStyle();

  const currentStyle = user?.letterboxStyle ?? DEFAULT_LETTERBOX_STYLE;

  return (
    <div className="flex w-full flex-col gap-3 rounded-lg border p-4 text-left">
      <div>
        <span className="block text-sm font-medium">Letterbox style</span>
        <span className="block text-xs text-muted-foreground">
          Default framing for new posts with photos that don&rsquo;t fill the
          frame. Existing posts keep their framing.
        </span>
      </div>
      <RadioGroup
        value={currentStyle}
        onValueChange={value => {
          const parsed = letterboxStyleSchema.safeParse(value);
          if (parsed.success) {
            updateStyle(parsed.data);
          }
        }}
        disabled={isPending}
        className="gap-3"
      >
        {letterboxOptions.map(option => (
          <div key={option.value} className="flex items-start gap-3">
            <RadioGroupItem
              value={option.value}
              id={`letterbox-${option.value}`}
              className="mt-0.5"
            />
            <Label
              htmlFor={`letterbox-${option.value}`}
              className="cursor-pointer font-normal"
            >
              <span className="block text-sm font-medium">{option.label}</span>
              <span className="block text-xs text-muted-foreground">
                {option.description}
              </span>
            </Label>
          </div>
        ))}
      </RadioGroup>
    </div>
  );
}
