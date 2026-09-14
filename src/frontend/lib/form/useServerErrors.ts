import type { FieldValues, Path, UseFormSetError } from "react-hook-form";

import type { ApiError } from "@/backend/lib/responses";
import { apiErrorMessage } from "@/frontend/lib/api-error";

type EdenServerError = { value?: ApiError };

export function useServerErrors<T extends FieldValues>(
  setError: UseFormSetError<T>
): (err: unknown) => void {
  return (err: unknown) => {
    const violations =
      err != null && typeof err === "object" && "value" in err
        ? (err as EdenServerError).value?.violations
        : undefined;

    if (violations?.length) {
      for (const v of violations) {
        setError(v.field as Path<T>, { message: v.message });
      }
    } else {
      setError("root", {
        message: apiErrorMessage(err, "An unexpected error occurred")
      });
    }
  };
}
