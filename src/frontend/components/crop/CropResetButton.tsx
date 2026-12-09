import { RotateCcw } from "lucide-react";

type CropResetButtonProps = {
  onReset: () => void;
  disabled?: boolean;
};

export function CropResetButton({ onReset, disabled }: CropResetButtonProps) {
  return (
    <button
      type="button"
      disabled={disabled}
      onPointerDown={e => e.stopPropagation()}
      onClick={e => {
        e.stopPropagation();
        onReset();
      }}
      title="Back to original"
      className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-white/10 bg-black/60 px-3 py-1 text-xs text-white shadow-xs backdrop-blur-md transition-colors hover:bg-black/80 disabled:cursor-not-allowed disabled:opacity-60"
    >
      <RotateCcw className="size-3.5" />
      <span>Reset</span>
    </button>
  );
}
