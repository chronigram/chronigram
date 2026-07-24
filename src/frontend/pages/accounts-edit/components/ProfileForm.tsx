import { useState } from "react";

import { zodResolver } from "@hookform/resolvers/zod";
import { Controller, useForm } from "react-hook-form";
import { z } from "zod";

import { api } from "@/frontend/api/api";
import type {
  CurrentUser,
  UpdateProfileBody
} from "@/frontend/api/users/types";
import {
  Avatar,
  AvatarFallback,
  AvatarImage
} from "@/frontend/components/ui/avatar";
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
import { mediaUrl } from "@/frontend/lib/media";
import { initials } from "@/frontend/lib/string";
import { normalizeEmail } from "@/shared/users";

const profileSchema = z.object({
  name: z
    .string()
    .min(2, "Name must be at least 2 characters.")
    .max(100, "Name must be at most 100 characters."),
  username: z
    .string()
    .min(1, "Username is required.")
    .regex(
      /^[a-z][a-z0-9_]{2,29}$/,
      "3–30 chars, start with a letter, lowercase letters/digits/underscore only."
    ),
  email: z.email("A valid email is required."),
  bio: z.string().max(500).nullish(),
  avatarMediaId: z.string().nullish()
});

type ProfileFormValues = z.infer<typeof profileSchema>;

export type ProfileFormProps = {
  user: CurrentUser;
  submitting: boolean;
  onSubmit: (values: UpdateProfileBody) => Promise<void>;
  onCancel: () => void;
};

export function ProfileForm({
  user,
  submitting,
  onSubmit,
  onCancel
}: ProfileFormProps) {
  const {
    control,
    handleSubmit,
    watch,
    setError,
    formState: { errors, isSubmitting }
  } = useForm<ProfileFormValues>({
    resolver: zodResolver(profileSchema),
    defaultValues: {
      name: user.name,
      username: user.username ?? "",
      email: user.email,
      bio: user.bio ?? null,
      avatarMediaId: user.avatarMediaId ?? null
    }
  });

  // UI-only: avatar is uploaded out-of-band, so the thumb preview lives in
  // local state while the media id is tracked as a form field.
  const [avatarPreviewKey, setAvatarPreviewKey] = useState<string | null>(
    user.avatar?.variants?.thumb ?? null
  );
  const [uploadError, setUploadError] = useState<string | null>(null);

  const handleServerError = useServerErrors(setError);

  const name = watch("name");
  const busy = submitting || isSubmitting;

  async function submit(values: ProfileFormValues) {
    try {
      await onSubmit({
        ...values,
        email: normalizeEmail(values.email),
        bio: values.bio || null,
        avatarMediaId: values.avatarMediaId ?? null
      });
    } catch (err) {
      handleServerError(err);
    }
  }

  return (
    <Card className="w-full max-w-md">
      <CardHeader>
        <CardTitle>Edit profile</CardTitle>
        <CardDescription>Update how you appear on Chronigram</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit(submit)}>
          <FieldGroup>
            <Controller
              name="avatarMediaId"
              control={control}
              render={({ field }) => (
                <Field orientation="horizontal">
                  <Avatar size="lg" className="size-16">
                    {avatarPreviewKey && (
                      <AvatarImage src={mediaUrl(avatarPreviewKey)} />
                    )}
                    <AvatarFallback className="text-lg">
                      {initials(name || user.name)}
                    </AvatarFallback>
                  </Avatar>
                  <FieldLabel
                    htmlFor={field.name}
                    className="cursor-pointer text-sm font-medium text-primary hover:underline"
                  >
                    Change photo
                  </FieldLabel>
                  <Input
                    id={field.name}
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/avif"
                    className="hidden"
                    onChange={async e => {
                      setUploadError(null);
                      const file = e.target.files?.[0];
                      if (!file) return;
                      try {
                        const { data: media, error: uploadError } =
                          await api.media.post({ file });
                        if (uploadError) throw uploadError;
                        field.onChange(media.id);
                        setAvatarPreviewKey(media.variants?.thumb ?? null);
                      } catch (err) {
                        setUploadError(
                          err instanceof Error
                            ? err.message
                            : "Avatar upload failed"
                        );
                      }
                    }}
                  />
                </Field>
              )}
            />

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
              name="username"
              control={control}
              render={({ field, fieldState }) => (
                <Field data-invalid={fieldState.invalid}>
                  <FieldLabel htmlFor={field.name}>Username</FieldLabel>
                  <Input
                    {...field}
                    id={field.name}
                    aria-invalid={fieldState.invalid}
                    onChange={e => field.onChange(e.target.value.toLowerCase())}
                    autoCapitalize="none"
                    autoCorrect="off"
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
                    aria-invalid={fieldState.invalid}
                    autoComplete="email"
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
                  />
                  {fieldState.invalid && (
                    <FieldError errors={[fieldState.error]} />
                  )}
                </Field>
              )}
            />

            {(uploadError || errors.root) && (
              <FieldError>{uploadError ?? errors.root?.message}</FieldError>
            )}

            <Field orientation="horizontal" className="justify-between">
              <Button
                type="button"
                variant="ghost"
                onClick={onCancel}
                disabled={busy}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={busy}>
                {busy ? "Saving…" : "Save"}
              </Button>
            </Field>
          </FieldGroup>
        </form>
      </CardContent>
    </Card>
  );
}
