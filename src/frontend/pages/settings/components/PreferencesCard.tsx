import { cn } from "cn";
import { Monitor, Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";

import { useUpdateLetterboxStyle } from "@/frontend/api/users/mutation/useUpdateLetterboxStyle";
import { useUser } from "@/frontend/api/users/query/useUser";
import {
  LETTERBOX_LABELS,
  letterboxTreatment
} from "@/frontend/components/media/letterbox";
import { Card } from "@/frontend/components/ui/card";
import {
  DEFAULT_LETTERBOX_STYLE,
  LETTERBOX_STYLES,
  letterboxStyleSchema
} from "@/shared/media";

const themeOptions = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
  { value: "system", label: "System", icon: Monitor }
] as const;

export function PreferencesCard() {
  const { theme, setTheme } = useTheme();
  const activeTheme = theme ?? "light";

  const { data: user } = useUser();
  const { mutate: updateStyle, isPending } = useUpdateLetterboxStyle();
  const currentStyle = user?.letterboxStyle ?? DEFAULT_LETTERBOX_STYLE;

  return (
    <Card className="gap-0! py-0! overflow-hidden @container divide-y divide-border">
      {/* Theme row */}
      <div className="flex items-center justify-between gap-3 px-4 py-3.5 @max-[430px]:flex-col @max-[430px]:items-start @max-[430px]:gap-2.5">
        <span className="text-sm font-medium">Appearance</span>
        <div
          role="group"
          aria-label="Theme selection"
          className="inline-flex gap-0.5 rounded-full bg-muted p-[3px] @max-[430px]:w-full"
        >
          {themeOptions.map(({ value, label, icon: Icon }) => {
            const isSelected = activeTheme === value;
            return (
              <button
                key={value}
                type="button"
                aria-pressed={isSelected}
                onClick={() => setTheme(value)}
                className={cn(
                  "inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-[5px] text-xs font-medium text-muted-foreground transition-colors hover:text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring @max-[430px]:flex-1 @max-[430px]:justify-center",
                  isSelected && "bg-background text-foreground shadow-sm"
                )}
              >
                <Icon aria-hidden="true" className="size-[13px] shrink-0" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Letterbox pref */}
      <div className="px-4 py-3.5">
        <div>
          <span className="block text-sm font-medium">Letterbox style</span>
          <span className="block text-xs text-muted-foreground">
            Default framing for new posts with photos that don&rsquo;t fill the
            frame. Existing posts keep their framing.
          </span>
        </div>

        <div className="relative mt-2 aspect-square w-full overflow-hidden rounded-lg border bg-card flex items-center justify-center">
          {/* Mat layer */}
          <div
            className={cn(
              "absolute inset-0",
              letterboxTreatment(currentStyle).frameClassName
            )}
          />

          {/* Blur mat (only when style = blur) */}
          {currentStyle === "blur" && (
            <img
              src="/letterbox-preview.jpg"
              aria-hidden
              alt=""
              className="absolute inset-0 h-full w-full scale-125 object-cover blur-[7px]"
            />
          )}

          {/* Photo */}
          <img
            src="/letterbox-preview.jpg"
            alt=""
            className="relative z-[1] h-[82%] w-auto"
          />

          {/* Overlay pill (dock language) */}
          <div
            role="group"
            aria-label="Letterbox style selection"
            className="absolute inset-x-0 bottom-2.5 z-[2] mx-auto flex w-fit max-w-[calc(100%-1.25rem)] flex-wrap justify-center gap-0.5 rounded-full border border-border/60 bg-background/72 p-1 shadow-sm backdrop-blur-[10px]"
          >
            {LETTERBOX_STYLES.map(style => {
              const isSelected = currentStyle === style;
              return (
                <button
                  key={style}
                  type="button"
                  aria-pressed={isSelected}
                  disabled={isPending}
                  onClick={() => {
                    const parsed = letterboxStyleSchema.safeParse(style);
                    if (parsed.success) {
                      updateStyle(parsed.data);
                    }
                  }}
                  className={cn(
                    "cursor-pointer rounded-full px-2 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50",
                    isSelected &&
                      "bg-background text-foreground shadow-[0_1px_3px_rgb(0_0_0/0.1)]"
                  )}
                >
                  {LETTERBOX_LABELS[style]}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </Card>
  );
}
