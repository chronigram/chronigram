import { useEffect } from "react";

import { zodResolver } from "@hookform/resolvers/zod";
import { Controller, useForm } from "react-hook-form";
import { Navigate, useNavigate } from "react-router";
import { z } from "zod";

import { signOut, useSession } from "@/frontend/api/auth";
import { useCompleteProfile } from "@/frontend/api/users/mutation/useCompleteProfile";
import { useUser } from "@/frontend/api/users/query/useUser";
import { PageLayout } from "@/frontend/components/layout/PageLayout";
import { Button } from "@/frontend/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle
} from "@/frontend/components/ui/card";
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel
} from "@/frontend/components/ui/field";
import { Input } from "@/frontend/components/ui/input";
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
    formState: { errors, isSubmitting }
  } = useForm<SetupFormInput, unknown, SetupFormOutput>({
    resolver: zodResolver(buildSetupFormSchema(requiresCredentialChange)),
    defaultValues: emptyDefaults
  });
  const handleServerError = useServerErrors(setError);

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
      <PageLayout className="max-w-md">
        <p className="text-sm text-muted-foreground">Loading…</p>
      </PageLayout>
    );
  }

  return (
    <PageLayout className="max-w-md">
      <Card className="w-full">
        <CardHeader>
          <CardTitle>Set up your account</CardTitle>
          <CardDescription>
            {requiresCredentialChange
              ? "Finish your profile and choose your own password."
              : "Finish your profile to join the timeline."}
          </CardDescription>
        </CardHeader>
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
                      aria-invalid={fieldState.invalid}
                    />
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
                    <Input
                      {...field}
                      id={field.name}
                      onChange={event =>
                        field.onChange(event.target.value.toLowerCase())
                      }
                      autoComplete="username"
                      autoCapitalize="none"
                      autoCorrect="off"
                      placeholder="lowercase letters, digits, underscore"
                      aria-invalid={fieldState.invalid}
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
                    <FieldLabel htmlFor={field.name}>Bio (optional)</FieldLabel>
                    <Textarea
                      {...field}
                      id={field.name}
                      maxLength={500}
                      aria-invalid={fieldState.invalid}
                    />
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
                        <Input
                          {...field}
                          id={field.name}
                          type="password"
                          autoComplete="current-password"
                          placeholder="The password you signed in with"
                          aria-invalid={fieldState.invalid}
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
                        <Input
                          {...field}
                          id={field.name}
                          type="password"
                          autoComplete="new-password"
                          placeholder="At least 8 characters"
                          aria-invalid={fieldState.invalid}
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
                        <Input
                          {...field}
                          id={field.name}
                          type="password"
                          autoComplete="new-password"
                          aria-invalid={fieldState.invalid}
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
