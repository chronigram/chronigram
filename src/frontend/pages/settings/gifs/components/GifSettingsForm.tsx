import { useEffect, useId, useRef, useState } from "react";

import { zodResolver } from "@hookform/resolvers/zod";
import { cn } from "cn";
import { Loader2 } from "lucide-react";
import { type Control, Controller, useForm } from "react-hook-form";

import type { AdminGifSettingsResponse } from "@/backend/modules/gifs/model";
import { useTestGifKey } from "@/frontend/api/gifs/mutation/useTestGifKey";
import { useUpdateGifSettings } from "@/frontend/api/gifs/mutation/useUpdateGifSettings";
import {
  SegmentedControl,
  SegmentedControlItem
} from "@/frontend/components/segmented-control/SegmentedControl";
import { Button } from "@/frontend/components/ui/button";
import { Card, CardContent } from "@/frontend/components/ui/card";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldTitle
} from "@/frontend/components/ui/field";
import { PasswordInput } from "@/frontend/components/ui/password-input";
import {
  RadioGroup,
  RadioGroupItem
} from "@/frontend/components/ui/radio-group";
import { Switch } from "@/frontend/components/ui/switch";
import { apiErrorMessage } from "@/frontend/lib/api-error";
import { useServerErrors } from "@/frontend/lib/form/useServerErrors";
import {
  GIF_CONTENT_RATINGS,
  GIF_SEARCH_PROVIDERS_LIST,
  type GifContentRating,
  type GifSearchProvider,
  type UpdateGifSettingsBody,
  UpdateGifSettingsBodySchema
} from "@/shared/gifs";

type GifSettingsFormValues = UpdateGifSettingsBody;

type KeyFieldName = "klipyApiKey" | "giphyApiKey";
type ClearKeyFieldName = "clearKlipyApiKey" | "clearGiphyApiKey";

type KeyFieldConfig = {
  provider: GifSearchProvider;
  name: KeyFieldName;
  clearName: ClearKeyFieldName;
  label: string;
  hasSavedKey: boolean;
  hint: string | null;
};

type TestFeedback = {
  provider: GifSearchProvider;
  ok: boolean;
  message: string;
};

const PROVIDER_LABELS: Record<GifSearchProvider, string> = {
  klipy: "Klipy",
  giphy: "Giphy"
};

const CONTENT_RATING_LABELS: Record<GifContentRating, string> = {
  g: "Strict",
  pg: "Moderate",
  "pg-13": "Relaxed",
  off: "Off"
};

function toFormValues(
  settings: AdminGifSettingsResponse
): GifSettingsFormValues {
  return {
    enabled: settings.enabled,
    provider: settings.provider,
    contentRating: settings.contentRating,
    klipyApiKey: "",
    giphyApiKey: "",
    clearKlipyApiKey: false,
    clearGiphyApiKey: false
  };
}

export function GifSettingsForm({
  settings
}: {
  settings: AdminGifSettingsResponse;
}) {
  const updateSettings = useUpdateGifSettings();
  const testKey = useTestGifKey();
  const [testFeedback, setTestFeedback] = useState<TestFeedback | null>(null);
  const [saveConfirmed, setSaveConfirmed] = useState(false);
  const enabledId = useId();
  const testRequestIdRef = useRef(0);
  const savedValuesRef = useRef<string | null>(null);

  const {
    control,
    handleSubmit,
    reset,
    setError,
    setValue,
    watch,
    clearErrors,
    formState: { errors, isDirty, isSubmitting }
  } = useForm<GifSettingsFormValues>({
    resolver: zodResolver(UpdateGifSettingsBodySchema),
    defaultValues: toFormValues(settings)
  });

  const handleServerError = useServerErrors(setError);

  const provider = watch("provider");
  const contentRating = watch("contentRating");
  const klipyApiKey = watch("klipyApiKey") ?? "";
  const giphyApiKey = watch("giphyApiKey") ?? "";
  const clearingKlipy = watch("clearKlipyApiKey") ?? false;
  const clearingGiphy = watch("clearGiphyApiKey") ?? false;
  const saving = updateSettings.isPending || isSubmitting;

  useEffect(() => {
    const subscription = watch(values => {
      if (savedValuesRef.current === null) return;
      if (JSON.stringify(values) === savedValuesRef.current) return;
      savedValuesRef.current = null;
      setSaveConfirmed(false);
    });

    return () => subscription.unsubscribe();
  }, [watch]);

  const keyFields: readonly KeyFieldConfig[] = [
    {
      provider: "klipy",
      name: "klipyApiKey",
      clearName: "clearKlipyApiKey",
      label: "Klipy API key",
      hasSavedKey: settings.hasKlipyApiKey,
      hint: settings.klipyApiKeyHint
    },
    {
      provider: "giphy",
      name: "giphyApiKey",
      clearName: "clearGiphyApiKey",
      label: "Giphy API key",
      hasSavedKey: settings.hasGiphyApiKey,
      hint: settings.giphyApiKeyHint
    }
  ];

  function invalidateTestRequest() {
    testRequestIdRef.current += 1;
    setTestFeedback(null);
    return testRequestIdRef.current;
  }

  async function handleTest(providerName: GifSearchProvider) {
    const requestId = invalidateTestRequest();
    const typedKey = (
      providerName === "klipy" ? klipyApiKey : giphyApiKey
    ).trim();
    const hasSavedKey =
      providerName === "klipy"
        ? settings.hasKlipyApiKey
        : settings.hasGiphyApiKey;
    const clearing = providerName === "klipy" ? clearingKlipy : clearingGiphy;

    if (!typedKey && (!hasSavedKey || clearing)) {
      setTestFeedback({
        provider: providerName,
        ok: false,
        message: "Enter a key first"
      });
      return;
    }

    try {
      await testKey.mutateAsync({
        provider: providerName,
        contentRating,
        ...(typedKey ? { apiKey: typedKey } : {})
      });
      if (requestId !== testRequestIdRef.current) return;
      setTestFeedback({
        provider: providerName,
        ok: true,
        message: "Key verified"
      });
    } catch (error) {
      if (requestId !== testRequestIdRef.current) return;
      setTestFeedback({
        provider: providerName,
        ok: false,
        message: apiErrorMessage(error, "Could not verify the key")
      });
    }
  }

  function clearSavedKey(config: KeyFieldConfig) {
    setValue(config.name, "");
    setValue(config.clearName, true, { shouldDirty: true });
    invalidateTestRequest();
    clearErrors([config.name, config.clearName]);
  }

  function undoClearKey(config: KeyFieldConfig) {
    setValue(config.clearName, false, { shouldDirty: true });
    invalidateTestRequest();
    clearErrors([config.name, config.clearName]);
  }

  async function submit(values: GifSettingsFormValues) {
    invalidateTestRequest();
    savedValuesRef.current = null;
    setSaveConfirmed(false);

    const payload: UpdateGifSettingsBody = {
      enabled: values.enabled,
      provider: values.provider,
      contentRating: values.contentRating
    };

    const klipyReplacement = values.klipyApiKey?.trim();
    const giphyReplacement = values.giphyApiKey?.trim();
    if (klipyReplacement) payload.klipyApiKey = klipyReplacement;
    if (giphyReplacement) payload.giphyApiKey = giphyReplacement;
    if (values.clearKlipyApiKey) payload.clearKlipyApiKey = true;
    if (values.clearGiphyApiKey) payload.clearGiphyApiKey = true;

    try {
      const next = await updateSettings.mutateAsync(payload);
      const nextValues = toFormValues(next);
      savedValuesRef.current = JSON.stringify(nextValues);
      reset(nextValues);
      setSaveConfirmed(true);
    } catch (error) {
      handleServerError(error);
    }
  }

  return (
    <form onSubmit={handleSubmit(submit)}>
      <div className="flex flex-col gap-5">
        <Card>
          <CardContent>
            <FieldGroup>
              <Controller
                name="enabled"
                control={control}
                render={({ field }) => (
                  <Field orientation="horizontal">
                    <FieldContent>
                      <FieldLabel htmlFor={enabledId}>
                        Enable GIF picker
                      </FieldLabel>
                      <FieldDescription>
                        Show a GIF search button in comment composers.
                      </FieldDescription>
                    </FieldContent>
                    <Switch
                      id={enabledId}
                      checked={field.value}
                      onCheckedChange={field.onChange}
                      onBlur={field.onBlur}
                      disabled={saving}
                    />
                  </Field>
                )}
              />

              <Controller
                name="provider"
                control={control}
                render={({ field, fieldState }) => (
                  <Field data-invalid={fieldState.invalid}>
                    <FieldTitle>Provider</FieldTitle>
                    <RadioGroup
                      value={field.value}
                      onValueChange={value => {
                        field.onChange(value);
                        invalidateTestRequest();
                        clearErrors(["provider", "klipyApiKey", "giphyApiKey"]);
                        clearErrors("root");
                      }}
                      disabled={saving}
                      className="grid-cols-2"
                      aria-label="GIF search provider"
                    >
                      {GIF_SEARCH_PROVIDERS_LIST.map(value => (
                        <label
                          key={value}
                          htmlFor={`gif-provider-${value}`}
                          className="flex h-10 cursor-pointer items-center gap-2 rounded-2xl bg-background px-3.5 text-sm shadow-xs dark:bg-input/30 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50"
                        >
                          <RadioGroupItem
                            value={value}
                            id={`gif-provider-${value}`}
                          />
                          {PROVIDER_LABELS[value]}
                        </label>
                      ))}
                    </RadioGroup>
                    <FieldDescription>
                      Both providers keep their own key below. Only the selected
                      one is used.
                    </FieldDescription>
                    {fieldState.invalid && (
                      <FieldError errors={[fieldState.error]} />
                    )}
                  </Field>
                )}
              />

              <Controller
                name="contentRating"
                control={control}
                render={({ field, fieldState }) => (
                  <Field data-invalid={fieldState.invalid}>
                    <FieldTitle>Content rating</FieldTitle>
                    <SegmentedControl
                      value={field.value}
                      onValueChange={field.onChange}
                      disabled={saving}
                      aria-label="Content rating"
                      aria-invalid={fieldState.invalid}
                    >
                      {GIF_CONTENT_RATINGS.map(value => (
                        <SegmentedControlItem key={value} value={value}>
                          {CONTENT_RATING_LABELS[value]}
                        </SegmentedControlItem>
                      ))}
                    </SegmentedControl>
                    {fieldState.invalid && (
                      <FieldError errors={[fieldState.error]} />
                    )}
                  </Field>
                )}
              />
            </FieldGroup>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex flex-col gap-7">
            <FieldGroup>
              {keyFields.map(config => (
                <GifApiKeyField
                  key={config.provider}
                  control={control}
                  config={config}
                  active={provider === config.provider}
                  clearing={
                    config.provider === "klipy" ? clearingKlipy : clearingGiphy
                  }
                  saving={saving}
                  testing={
                    testKey.isPending &&
                    testKey.variables?.provider === config.provider
                  }
                  testFeedback={
                    testFeedback?.provider === config.provider
                      ? testFeedback
                      : null
                  }
                  onTest={() => void handleTest(config.provider)}
                  onClear={() => clearSavedKey(config)}
                  onUndoClear={() => undoClearKey(config)}
                  onInputChange={() => {
                    invalidateTestRequest();
                    clearErrors(config.name);
                  }}
                />
              ))}
            </FieldGroup>
          </CardContent>
        </Card>

        {errors.root && <FieldError>{errors.root.message}</FieldError>}

        <div className="flex items-center justify-end gap-3">
          {saveConfirmed && (
            <p
              role="status"
              className="text-xs text-emerald-600 dark:text-emerald-400"
            >
              Settings saved
            </p>
          )}
          <Button type="submit" disabled={!isDirty || saving}>
            {saving ? "Saving…" : "Save"}
          </Button>
        </div>
      </div>
    </form>
  );
}

type GifApiKeyFieldProps = {
  control: Control<GifSettingsFormValues>;
  config: KeyFieldConfig;
  active: boolean;
  clearing: boolean;
  saving: boolean;
  testing: boolean;
  testFeedback: TestFeedback | null;
  onTest: () => void;
  onClear: () => void;
  onUndoClear: () => void;
  onInputChange: () => void;
};

function GifApiKeyField({
  control,
  config,
  active,
  clearing,
  saving,
  testing,
  testFeedback,
  onTest,
  onClear,
  onUndoClear,
  onInputChange
}: GifApiKeyFieldProps) {
  const { name, label, hasSavedKey, hint } = config;

  return (
    <Controller
      name={name}
      control={control}
      render={({ field, fieldState }) => (
        <Field data-invalid={fieldState.invalid}>
          <div className="flex items-center justify-between gap-3">
            <FieldLabel htmlFor={field.name}>{label}</FieldLabel>
            {active && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={onTest}
                disabled={saving || testing}
              >
                {testing && (
                  <Loader2 aria-hidden="true" className="animate-spin" />
                )}
                Test key
              </Button>
            )}
          </div>
          <PasswordInput
            {...field}
            value={field.value ?? ""}
            id={field.name}
            variant="soft"
            autoComplete="off"
            spellCheck={false}
            placeholder={
              clearing
                ? "Key will be removed on save"
                : hasSavedKey
                  ? "Enter new key to replace"
                  : `Paste your ${label}`
            }
            aria-invalid={fieldState.invalid}
            disabled={saving || clearing}
            onChange={event => {
              field.onChange(event);
              onInputChange();
            }}
          />
          <div className="flex min-h-5 items-center justify-between gap-3">
            <span className="text-xs text-muted-foreground">
              {clearing
                ? "Saved key will be removed when you save"
                : hasSavedKey
                  ? `Saved (${hint ?? "key on file"})`
                  : "No key saved"}
            </span>
            {hasSavedKey && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={clearing ? onUndoClear : onClear}
                disabled={saving}
              >
                {clearing ? "Undo" : "Clear"}
              </Button>
            )}
          </div>
          {fieldState.invalid && <FieldError errors={[fieldState.error]} />}
          {testFeedback && (
            <p
              role={testFeedback.ok ? "status" : "alert"}
              className={cn(
                "text-xs",
                testFeedback.ok
                  ? "text-emerald-600 dark:text-emerald-400"
                  : "text-destructive"
              )}
            >
              {testFeedback.message}
            </p>
          )}
        </Field>
      )}
    />
  );
}
