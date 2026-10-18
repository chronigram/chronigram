import { zodResolver } from "@hookform/resolvers/zod";
import { useForm, type Control, type FieldErrors } from "react-hook-form";
import { useNavigate, useSearchParams } from "react-router";
import { z } from "zod";

import { useAcceptInvite } from "@/frontend/api/invites/mutation/useAcceptInvite";
import { useInviteVerification } from "@/frontend/api/invites/query/useInviteVerification";
import { isNetworkFailure } from "@/frontend/lib/api-error";
import { useServerErrors } from "@/frontend/lib/form/useServerErrors";
import { newPasswordSchema } from "@/shared/users";

type AcceptInvitePageStatus = "checking" | "invalid" | "ready";
type DeadEndReason = "expired" | "used" | "network";

export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] || name;
}

export function resolveDeadEndReason(
  token: string | null,
  error: unknown
): DeadEndReason {
  if (!token) return "expired";
  if (isNetworkFailure(error)) return "network";
  if (
    error != null &&
    typeof error === "object" &&
    "status" in error &&
    (error as { status: unknown }).status === 409
  ) {
    return "used";
  }
  return "expired";
}

export const acceptInviteFormSchema = z
  .object({
    newPassword: newPasswordSchema,
    confirm: z.string()
  })
  .refine(v => v.newPassword === v.confirm, {
    message: "Passwords do not match.",
    path: ["confirm"]
  });

type AcceptInviteFormValues = z.infer<typeof acceptInviteFormSchema>;

type AcceptInvitePageViewModel = {
  status: AcceptInvitePageStatus;
  deadEnd: DeadEndReason | undefined;
  greeting: string;
  email: string;
  control: Control<AcceptInviteFormValues>;
  errors: FieldErrors<AcceptInviteFormValues>;
  isSubmitting: boolean;
  onSubmit: (e?: React.BaseSyntheticEvent) => Promise<void>;
};

export function useAcceptInvitePage(): AcceptInvitePageViewModel {
  const [searchParams] = useSearchParams();
  const token = searchParams.get("token");
  const { data: preview, isPending, error } = useInviteVerification(token);
  const acceptInvite = useAcceptInvite();
  const navigate = useNavigate();

  const checking = Boolean(token) && isPending;
  const invalid =
    !checking && (!token || Boolean(error) || preview === undefined);
  const status: AcceptInvitePageStatus = checking
    ? "checking"
    : invalid
      ? "invalid"
      : "ready";

  const deadEnd: DeadEndReason | undefined =
    status === "invalid" ? resolveDeadEndReason(token, error) : undefined;

  const greeting = preview ? firstName(preview.name) : "";
  const email = preview?.email ?? "";

  const form = useForm<AcceptInviteFormValues>({
    resolver: zodResolver(acceptInviteFormSchema),
    defaultValues: {
      newPassword: "",
      confirm: ""
    }
  });

  const handleServerError = useServerErrors(form.setError);

  const onSubmit = form.handleSubmit(async (values: AcceptInviteFormValues) => {
    if (!token) return;
    try {
      const result = await acceptInvite.mutateAsync({
        token,
        newPassword: values.newPassword
      });
      navigate(
        `/sign-in?email=${encodeURIComponent(result.email)}&accepted=1`,
        { replace: true }
      );
    } catch (err) {
      handleServerError(err);
    }
  });

  return {
    status,
    deadEnd,
    greeting,
    email,
    control: form.control,
    errors: form.formState.errors,
    isSubmitting: form.formState.isSubmitting || acceptInvite.isPending,
    onSubmit
  };
}
