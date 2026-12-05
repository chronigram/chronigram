import { useId } from "react";

import { cn } from "cn";
import { Monitor, Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { Link } from "react-router";

import { userIsAdmin } from "@/frontend/api/auth";
import { useAdminGifSettings } from "@/frontend/api/gifs/query/useAdminGifSettings";
import { useUpdateAutoEmbedGifs } from "@/frontend/api/users/mutation/useUpdateAutoEmbedGifs";
import { useUpdateLetterboxStyle } from "@/frontend/api/users/mutation/useUpdateLetterboxStyle";
import { useUser } from "@/frontend/api/users/query/useUser";
import {
  LETTERBOX_LABELS,
  letterboxTreatment
} from "@/frontend/components/media/letterbox";
import {
  SegmentedControl,
  SegmentedControlItem
} from "@/frontend/components/segmented-control/SegmentedControl";
import { Card } from "@/frontend/components/ui/card";
import { Switch } from "@/frontend/components/ui/switch";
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

  const switchId = useId();
  const { data: user } = useUser();
  const { mutate: updateAutoEmbedGifs } = useUpdateAutoEmbedGifs();
  const { mutate: updateStyle, isPending } = useUpdateLetterboxStyle();
  const currentStyle = user?.letterboxStyle ?? DEFAULT_LETTERBOX_STYLE;

  const isAdmin = userIsAdmin(user);
  const autoEmbedGifs = user?.autoEmbedGifs ?? true;
  const gifSettings = useAdminGifSettings({ enabled: isAdmin });
  const showKlipyKeyNote =
    isAdmin && autoEmbedGifs && gifSettings.data?.hasKlipyApiKey === false;

  return (
    <Card className="gap-0! py-0! overflow-hidden @container divide-y divide-border">
      {/* Theme row */}
      <div className="flex items-center justify-between gap-3 px-4 py-3.5 @max-[430px]:flex-col @max-[430px]:items-start @max-[430px]:gap-2.5">
        <span className="text-sm font-medium">Appearance</span>
        <SegmentedControl
          value={activeTheme}
          onValueChange={setTheme}
          aria-label="Theme selection"
        >
          {themeOptions.map(({ value, label, icon: Icon }) => (
            <SegmentedControlItem key={value} value={value}>
              <Icon aria-hidden="true" className="size-[13px] shrink-0" />
              <span>{label}</span>
            </SegmentedControlItem>
          ))}
        </SegmentedControl>
      </div>

      {/* Auto-embed GIF links */}
      <div className="flex items-center justify-between gap-3 px-4 py-3.5">
        <div className="min-w-0">
          <label htmlFor={switchId} className="cursor-pointer">
            <span className="block text-sm font-medium">
              Auto-embed GIF links
            </span>
            <span className="block text-xs text-muted-foreground">
              Turn pasted or typed Tenor, Klipy, and Giphy links in comments
              into images.
            </span>
          </label>
          {showKlipyKeyNote && (
            <p className="mt-1.5 text-xs text-muted-foreground">
              Klipy page links may not embed without an API key.{" "}
              <Link
                to="/settings/admin/gifs"
                className="font-medium text-foreground underline underline-offset-2 hover:text-primary"
              >
                Add a Klipy API key
              </Link>
            </p>
          )}
        </div>
        <Switch
          id={switchId}
          checked={autoEmbedGifs}
          onCheckedChange={updateAutoEmbedGifs}
        />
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
            className="relative z-1 h-[82%] w-auto"
          />

          {/* Overlay pill (dock language) */}
          <SegmentedControl
            variant="overlay"
            value={currentStyle}
            onValueChange={value => {
              const parsed = letterboxStyleSchema.safeParse(value);
              if (parsed.success) {
                updateStyle(parsed.data);
              }
            }}
            aria-label="Letterbox style selection"
            className="absolute inset-x-0 bottom-2.5 z-[2]"
          >
            {LETTERBOX_STYLES.map(style => (
              <SegmentedControlItem
                key={style}
                value={style}
                disabled={isPending}
              >
                {LETTERBOX_LABELS[style]}
              </SegmentedControlItem>
            ))}
          </SegmentedControl>
        </div>
      </div>
    </Card>
  );
}
