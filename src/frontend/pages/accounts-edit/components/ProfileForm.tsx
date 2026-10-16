import { useState } from "react";

import { zodResolver } from "@hookform/resolvers/zod";
import { cn } from "cn";
import { Camera } from "lucide-react";
import { Controller, useForm } from "react-hook-form";
import { z } from "zod";

import type { CurrentUser } from "@/backend/modules/users/model";
import { api } from "@/frontend/api/eden";
import { CropOverlay } from "@/frontend/components/crop/CropOverlay";
import {
  Avatar,
  AvatarFallback,
  AvatarImage
} from "@/frontend/components/ui/avatar";
import { Button } from "@/frontend/components/ui/button";
import { Card, CardContent } from "@/frontend/components/ui/card";
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel
} from "@/frontend/components/ui/field";
import { Input } from "@/frontend/components/ui/input";
import { Textarea } from "@/frontend/components/ui/textarea";
import { apiErrorMessage } from "@/frontend/lib/api-error";
import { useServerErrors } from "@/frontend/lib/form/useServerErrors";
import { mediaUrl } from "@/frontend/lib/media";
import { initials } from "@/frontend/lib/string";
import { ACCEPTED_IMAGE_TYPES_ACCEPT } from "@/shared/media";
import {
  avatarMediaIdSchema,
  bioSchema,
  nameSchema,
  normalizedEmailSchema,
  type UpdateProfileBody,
  usernameSchema
} from "@/shared/users";

const profileSchema = z.object({
  name: nameSchema,
  username: usernameSchema,
  email: normalizedEmailSchema,
  bio: bioSchema.nullish(),
  avatarMediaId: avatarMediaIdSchema.nullish()
});

type ProfileFormInput = z.input<typeof profileSchema>;
type ProfileFormOutput = z.output<typeof profileSchema>;

type ProfileFormProps = {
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
  } = useForm<ProfileFormInput, unknown, ProfileFormOutput>({
    resolver: zodResolver(profileSchema),
    defaultValues: {
      name: user.name,
      username: user.username ?? "",
      email: user.email,
      bio: user.bio ?? null,
      avatarMediaId: user.avatarMediaId ?? null
    }
  });

  const [avatarPreviewKey, setAvatarPreviewKey] = useState<string | null>(
    user.avatar?.variants?.thumb ?? null
  );
  const [pendingAvatar, setPendingAvatar] = useState<File | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const handleServerError = useServerErrors(setError);

  const name = watch("name");
  const username = watch("username");
  const bio = watch("bio");
  const bioLength = (bio ?? "").length;
  const busy = submitting || isSubmitting;

  async function submit(values: ProfileFormOutput) {
    try {
      await onSubmit({
        ...values,
        bio: values.bio || null,
        avatarMediaId: values.avatarMediaId ?? null
      });
    } catch (err) {
      handleServerError(err);
    }
  }

  return (
    <form onSubmit={handleSubmit(submit)}>
      <div className="flex flex-col gap-6">
        <section className="flex flex-col items-center gap-3.5 text-center">
          <Controller
            name="avatarMediaId"
            control={control}
            render={({ field }) => (
              <>
                <label
                  htmlFor={field.name}
                  className="group relative inline-flex cursor-pointer rounded-full"
                >
                  <Avatar size="lg" className="size-24">
                    {avatarPreviewKey && (
                      <AvatarImage src={mediaUrl(avatarPreviewKey)} />
                    )}
                    <AvatarFallback className="text-2xl">
                      {initials(name || user.name)}
                    </AvatarFallback>
                  </Avatar>

                  <span className="pointer-coarse:hidden absolute inset-0 flex flex-col items-center justify-center gap-0.5 rounded-full bg-black/45 text-white opacity-0 transition-opacity group-hover:opacity-100">
                    <Camera className="size-5" aria-hidden="true" />
                    <span className="text-[11px] font-semibold">Change</span>
                  </span>

                  <span className="pointer-coarse:flex absolute right-0 bottom-0 hidden size-7 items-center justify-center rounded-full border border-border bg-background text-muted-foreground">
                    <Camera className="size-3.5" aria-hidden="true" />
                  </span>
                </label>
                <Input
                  id={field.name}
                  type="file"
                  accept={ACCEPTED_IMAGE_TYPES_ACCEPT}
                  className="hidden"
                  onChange={e => {
                    setUploadError(null);
                    const file = e.target.files?.[0];
                    if (!file) return;
                    e.target.value = "";
                    setPendingAvatar(file);
                  }}
                />
                {pendingAvatar && (
                  <CropOverlay
                    source={{ kind: "file", file: pendingAvatar }}
                    lockAspect={1}
                    headerLabel="Profile photo"
                    applyLabel="Save"
                    onApply={async cropped => {
                      try {
                        const { data: media, error: uploadError } =
                          await api.media.post({
                            file: cropped,
                            expectedUploaderId: user.id
                          });
                        if (uploadError) throw uploadError;
                        field.onChange(media.id);
                        setAvatarPreviewKey(media.variants?.thumb ?? null);
                        setPendingAvatar(null);
                      } catch (err) {
                        throw new Error(
                          apiErrorMessage(err, "Avatar upload failed")
                        );
                      }
                    }}
                    onCancel={() => setPendingAvatar(null)}
                  />
                )}
              </>
            )}
          />
          <div className="flex flex-col items-center gap-1">
            <h2 className="text-2xl font-bold tracking-tight">
              {name || user.name}
            </h2>
            <p className="text-sm text-muted-foreground">
              @{username || user.username}
            </p>
          </div>
        </section>

        <Card className="w-full">
          <CardContent>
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
                    <div className="flex h-10 items-center gap-1 rounded-2xl bg-background pr-3 pl-3.5 text-sm shadow-xs focus-within:ring-2 focus-within:ring-primary/20 dark:bg-input/30">
                      <span className="shrink-0 text-muted-foreground">@</span>
                      <Input
                        {...field}
                        id={field.name}
                        aria-invalid={fieldState.invalid}
                        variant="bare"
                        onChange={e =>
                          field.onChange(e.target.value.toLowerCase())
                        }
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
                      aria-invalid={fieldState.invalid}
                      autoComplete="email"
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
          </CardContent>
        </Card>
      </div>
    </form>
  );
}
