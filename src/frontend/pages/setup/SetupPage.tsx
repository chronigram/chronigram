import { useEffect } from "react";

import { zodResolver } from "@hookform/resolvers/zod";
import { cn } from "cn";
import { Controller, useForm } from "react-hook-form";
import { Navigate, useNavigate } from "react-router";
import { z } from "zod";

import { signOut, useSession } from "@/frontend/api/auth";
import { useCompleteProfile } from "@/frontend/api/users/mutation/useCompleteProfile";
import { useUser } from "@/frontend/api/users/query/useUser";
import { PageLayout } from "@/frontend/components/layout/PageLayout";
import { Button } from "@/frontend/components/ui/button";
import { Card, CardContent } from "@/frontend/components/ui/card";
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel
} from "@/frontend/components/ui/field";
import { Input } from "@/frontend/components/ui/input";
import { PasswordInput } from "@/frontend/components/ui/password-input";
import { Textarea } from "@/frontend/components/ui/textarea";
import { useServerErrors } from "@/frontend/lib/form/useServerErrors";
import {
  bioSchema,
  nameSchema,
  normalizedEmailSchema,
  PASSWORD_MIN_LENGTH,
  PASSWORD_MIN_LENGTH_MESSAGE,
  usernameSchema
} from "@/shared/users";

function buildSetupFormSchema(requiresCredentialChange: boolean) {
  return z
    .object({
      name: nameSchema,
      email: normalizedEmailSchema,
      username: usernameSchema,
      bio: bioSchema.optional(),
      currentPassword: z.string(),
      newPassword: z.string(),
      confirmPassword: z.string()
    })
    .superRefine((values, ctx) => {
      if (!requiresCredentialChange) return;
      if (values.newPassword === "") {
        ctx.addIssue({
          code: "custom",
          path: ["newPassword"],
          message: "Choose a password to finish setup"
        });
        return;
      }
      if (values.newPassword.length < PASSWORD_MIN_LENGTH) {
        ctx.addIssue({
          code: "custom",
          path: ["newPassword"],
          message: PASSWORD_MIN_LENGTH_MESSAGE
        });
        return;
      }
      if (values.newPassword === values.currentPassword) {
        ctx.addIssue({
          code: "custom",
          path: ["newPassword"],
          message: "New password must differ from the current password"
        });
        return;
      }
      if (values.newPassword !== values.confirmPassword) {
        ctx.addIssue({
          code: "custom",
          path: ["confirmPassword"],
          message: "Passwords do not match"
        });
      }
    });
}

type SetupFormInput = z.input<ReturnType<typeof buildSetupFormSchema>>;
type SetupFormOutput = z.output<ReturnType<typeof buildSetupFormSchema>>;

const emptyDefaults: SetupFormInput = {
  name: "",
  email: "",
  username: "",
  bio: "",
  currentPassword: "",
  newPassword: "",
  confirmPassword: ""
};

export function SetupPage() {
  const { data: user, isLoading } = useUser();
  const { data: session, refetch: refetchSession } = useSession();
  const navigate = useNavigate();
  const completeProfile = useCompleteProfile();
  const requiresCredentialChange = user?.requiresCredentialChange ?? false;
  const {
    control,
    handleSubmit,
    reset,
    setError,
    watch,
    formState: { errors, isSubmitting }
  } = useForm<SetupFormInput, unknown, SetupFormOutput>({
    resolver: zodResolver(buildSetupFormSchema(requiresCredentialChange)),
    defaultValues: emptyDefaults
  });
  const handleServerError = useServerErrors(setError);
  const bioLength = (watch("bio") ?? "").length;

  useEffect(() => {
    if (!user) return;
    reset({
      name: user.name,
      email: user.email,
      username: user.username ?? "",
      bio: user.bio ?? "",
      currentPassword: "",
      newPassword: "",
      confirmPassword: ""
    });
  }, [reset, user]);

  async function onSubmit(values: SetupFormOutput) {
    const {
      currentPassword,
      newPassword,
      confirmPassword: _c,
      ...profile
    } = values;
    try {
      await completeProfile.mutateAsync({
        ...profile,
        ...(requiresCredentialChange && newPassword
          ? { credential: { currentPassword, newPassword } }
          : {})
      });
      await refetchSession();
      navigate("/", { replace: true });
    } catch (error) {
      handleServerError(error);
    }
  }

  async function onSkip() {
    await signOut();
    navigate("/sign-in", { replace: true });
  }

  const busy = isSubmitting || completeProfile.isPending;

  if (session && !session.user.mustChangeCredentials) {
    return <Navigate to="/" replace />;
  }

  if (isLoading || !user) {
    return (
      <PageLayout centered className="max-w-sm">
        <p className="text-sm text-muted-foreground">Loading…</p>
      </PageLayout>
    );
  }

  return (
    <PageLayout centered className="max-w-sm">
      <section className="text-center flex flex-col items-center gap-y-6 mb-6">
        <div>
          <img
            src="/logo.svg"
            alt=""
            aria-hidden="true"
            width={36}
            height={36}
          />
        </div>
        <div>
          <h1 className="text-2xl font-bold wrap-anywhere">
            Set up your account
          </h1>
          <small className="text-muted-foreground wrap-anywhere">
            {requiresCredentialChange
              ? "Finish your profile and choose your own password."
              : "Finish your profile to join the timeline."}
          </small>
        </div>
      </section>

      <Card className="w-full">
        <CardContent>
          <form onSubmit={handleSubmit(onSubmit)}>
            <FieldGroup>
              <Controller
                name="name"
                control={control}
                render={({ field, fieldState }) => (
                  <Field data-invalid={fieldState.invalid}>
                    <FieldLabel htmlFor={field.name}>Name</FieldLabel>
                    <Input
                      {...field}
                      id={field.name}
                      autoComplete="name"
                      aria-invalid={fieldState.invalid}
                      variant="soft"
                    />
                    {fieldState.invalid && (
                      <FieldError errors={[fieldState.error]} />
                    )}
                  </Field>
                )}
              />
              <Controller
                name="username"
                control={control}
                render={({ field, fieldState }) => (
                  <Field data-invalid={fieldState.invalid}>
                    <FieldLabel htmlFor={field.name}>Username</FieldLabel>
                    <div
                      className={cn(
                        "flex h-10 items-center gap-1 rounded-2xl bg-background pr-3 pl-3.5 text-base md:pointer-fine:text-sm shadow-xs focus-within:ring-2 focus-within:ring-primary/20 dark:bg-input/30",
                        fieldState.invalid &&
                          "ring-2 ring-destructive/20 dark:ring-destructive/40"
                      )}
                    >
                      <span className="shrink-0 text-muted-foreground">@</span>
                      <Input
                        {...field}
                        id={field.name}
                        aria-invalid={fieldState.invalid}
                        variant="bare"
                        onChange={e =>
                          field.onChange(e.target.value.toLowerCase())
                        }
                        autoComplete="username"
                        autoCapitalize="none"
                        autoCorrect="off"
                      />
                    </div>
                    {fieldState.invalid && (
                      <FieldError errors={[fieldState.error]} />
                    )}
                  </Field>
                )}
              />
              <Controller
                name="email"
                control={control}
                render={({ field, fieldState }) => (
                  <Field data-invalid={fieldState.invalid}>
                    <FieldLabel htmlFor={field.name}>Email</FieldLabel>
                    <Input
                      {...field}
                      id={field.name}
                      type="email"
                      autoComplete="email"
                      aria-invalid={fieldState.invalid}
                      variant="soft"
                    />
                    {fieldState.invalid && (
                      <FieldError errors={[fieldState.error]} />
                    )}
                  </Field>
                )}
              />
              <Controller
                name="bio"
                control={control}
                render={({ field, fieldState }) => (
                  <Field data-invalid={fieldState.invalid}>
                    <FieldLabel htmlFor={field.name}>Bio</FieldLabel>
                    <Textarea
                      {...field}
                      value={field.value ?? ""}
                      id={field.name}
                      aria-invalid={fieldState.invalid}
                      maxLength={500}
                      placeholder="Write a short bio…"
                      variant="soft"
                      className="min-h-29 resize-none"
                    />
                    <div className="flex justify-end">
                      <span
                        className={cn(
                          "text-xs tabular-nums text-muted-foreground transition-colors",
                          bioLength >= 450 && "font-medium text-destructive"
                        )}
                      >
                        {bioLength} / 500
                      </span>
                    </div>
                    {fieldState.invalid && (
                      <FieldError errors={[fieldState.error]} />
                    )}
                  </Field>
                )}
              />
              {requiresCredentialChange && (
                <>
                  <Controller
                    name="currentPassword"
                    control={control}
                    render={({ field, fieldState }) => (
                      <Field data-invalid={fieldState.invalid}>
                        <FieldLabel htmlFor={field.name}>
                          Current password
                        </FieldLabel>
                        <PasswordInput
                          {...field}
                          id={field.name}
                          autoComplete="current-password"
                          placeholder="The password you signed in with"
                          aria-invalid={fieldState.invalid}
                          variant="soft"
                        />
                        {fieldState.invalid && (
                          <FieldError errors={[fieldState.error]} />
                        )}
                      </Field>
                    )}
                  />
                  <Controller
                    name="newPassword"
                    control={control}
                    render={({ field, fieldState }) => (
                      <Field data-invalid={fieldState.invalid}>
                        <FieldLabel htmlFor={field.name}>
                          New password
                        </FieldLabel>
                        <PasswordInput
                          {...field}
                          id={field.name}
                          autoComplete="new-password"
                          placeholder="At least 8 characters"
                          aria-invalid={fieldState.invalid}
                          variant="soft"
                        />
                        {fieldState.invalid && (
                          <FieldError errors={[fieldState.error]} />
                        )}
                      </Field>
                    )}
                  />
                  <Controller
                    name="confirmPassword"
                    control={control}
                    render={({ field, fieldState }) => (
                      <Field data-invalid={fieldState.invalid}>
                        <FieldLabel htmlFor={field.name}>
                          Confirm new password
                        </FieldLabel>
                        <PasswordInput
                          {...field}
                          id={field.name}
                          autoComplete="new-password"
                          aria-invalid={fieldState.invalid}
                          variant="soft"
                        />
                        {fieldState.invalid && (
                          <FieldError errors={[fieldState.error]} />
                        )}
                      </Field>
                    )}
                  />
                </>
              )}
              {errors.root && <FieldError>{errors.root.message}</FieldError>}
              <Field orientation="horizontal" className="justify-between">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={onSkip}
                  disabled={busy}
                >
                  Sign out instead
                </Button>
                <Button type="submit" disabled={busy}>
                  {busy ? "Saving…" : "Save & continue"}
                </Button>
              </Field>
            </FieldGroup>
          </form>
        </CardContent>
      </Card>
    </PageLayout>
  );
}
