import { cn } from "cn";
import { Monitor, Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";

const options = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
  { value: "system", label: "System", icon: Monitor }
] as const;

export function AppearanceCard() {
  const { theme, setTheme } = useTheme();
  const active = theme ?? "light";

  return (
    <div className="flex w-full flex-col gap-3 rounded-lg border p-4 text-left">
      <div>
        <span className="block text-sm font-medium">Appearance</span>
        <span className="block text-xs text-muted-foreground">
          Customize how Chronigram looks on this device
        </span>
      </div>
      <div
        className="grid grid-cols-3 gap-2"
        role="group"
        aria-label="Theme selection"
      >
        {options.map(({ value, label, icon: Icon }) => {
          const isSelected = active === value;
          return (
            <button
              key={value}
              type="button"
              aria-pressed={isSelected}
              onClick={() => setTheme(value)}
              className={cn(
                "flex cursor-pointer items-center justify-center gap-2 rounded-md border p-2 text-xs font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
                isSelected
                  ? "border-primary bg-primary/10 text-primary"
                  : "border-border text-muted-foreground hover:bg-muted/50 hover:text-foreground"
              )}
            >
              <Icon aria-hidden="true" className="size-4 shrink-0" />
              <span>{label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
