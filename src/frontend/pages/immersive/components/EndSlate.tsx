import { apiErrorMessage } from "@/frontend/lib/api-error";

type EndSlateProps = {
  error?: unknown;
};

export function EndSlate({ error }: EndSlateProps) {
  if (error) {
    return (
      <div
        className="absolute inset-0 z-10 grid place-content-center justify-items-center gap-1.5 p-6 text-center text-white pointer-events-none animate-in fade-in duration-300"
        aria-live="assertive"
      >
        <div className="text-[17px] font-semibold tracking-tight text-white/90 max-w-[32ch]">
          {apiErrorMessage(error, "Failed to load photos")}
        </div>
      </div>
    );
  }

  return (
    <div
      className="absolute inset-0 z-10 grid place-content-center justify-items-center gap-1.5 p-6 text-center text-white pointer-events-none animate-in fade-in duration-300"
      aria-live="polite"
    >
      <div
        className="text-3xl leading-none mb-1.5 select-none"
        aria-hidden="true"
      >
        ❤️
      </div>
      <div className="text-[17px] font-semibold tracking-tight">
        All caught up
      </div>
      <div className="text-[13.5px] text-white/60 max-w-[30ch]">
        That is every photo shared so far.
      </div>
    </div>
  );
}
