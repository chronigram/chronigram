import { useEffect } from "react";

import { zodResolver } from "@hookform/resolvers/zod";
import { Controller, useForm } from "react-hook-form";
import { useNavigate } from "react-router";
import { z } from "zod";

import { changePassword, signOut } from "@/frontend/api/auth";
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
import { SetupProfileBodySchema } from "@/shared/users";

const setupFormSchema = SetupProfileBodySchema.extend({
  newPassword: z.union([
    z.literal(""),
    z.string().min(8, "Password must be at least 8 characters")
  ])
});

type SetupFormInput = z.input<typeof setupFormSchema>;
type SetupFormOutput = z.output<typeof setupFormSchema>;

const emptyDefaults: SetupFormInput = {
  name: "",
  email: "",
  username: "",
  bio: "",
  newPassword: ""
};

// Reachable while mustChangeCredentials is set
export function SetupPage() {
  const { data: user } = useUser();
  const navigate = useNavigate();
  const completeProfile = useCompleteProfile();
  const {
    control,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting }
  } = useForm<SetupFormInput, unknown, SetupFormOutput>({
    resolver: zodResolver(setupFormSchema),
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
      newPassword: ""
    });
  }, [reset, user]);

  async function onSubmit(values: SetupFormOutput) {
    const { newPassword, ...profile } = values;
    try {
      await completeProfile.mutateAsync(profile);
      if (newPassword) {
        const result = await changePassword({
          currentPassword: "",
          newPassword,
          revokeOtherSessions: false
        });
        if (result.error) {
          setError("root", {
            message: result.error.message ?? "Password change failed"
          });
          return;
        }
      }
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

  return (
    <PageLayout className="max-w-md">
      <Card className="w-full">
        <CardHeader>
          <CardTitle>Set up your account</CardTitle>
          <CardDescription>
            Update your profile and choose a real password before continuing.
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
              <Controller
                name="newPassword"
                control={control}
                render={({ field, fieldState }) => (
                  <Field data-invalid={fieldState.invalid}>
                    <FieldLabel htmlFor={field.name}>New password</FieldLabel>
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
