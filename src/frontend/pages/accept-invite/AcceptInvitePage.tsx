import { Link2Off } from "lucide-react";
import { Controller } from "react-hook-form";

import { PageLayout } from "@/frontend/components/layout/PageLayout";
import { Button } from "@/frontend/components/ui/button";
import { Card, CardContent } from "@/frontend/components/ui/card";
import { Label } from "@/frontend/components/ui/label";
import { PasswordInput } from "@/frontend/components/ui/password-input";

import { useAcceptInvitePage } from "./hooks/useAcceptInvitePage";

export function AcceptInvitePage() {
  const {
    status,
    deadEnd,
    greeting,
    email,
    control,
    errors,
    isSubmitting,
    onSubmit
  } = useAcceptInvitePage();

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
        {status === "ready" && (
          <div>
            <h1 className="text-2xl font-bold wrap-anywhere">
              Welcome, {greeting}
            </h1>
            <small className="text-muted-foreground wrap-anywhere">
              {email}
            </small>
          </div>
        )}
        {status === "checking" && (
          <div role="status">
            <small className="animate-pulse text-muted-foreground">
              Checking your invite…
            </small>
          </div>
        )}
      </section>

      {status === "checking" && (
        <Card className="w-full" aria-hidden="true">
          <CardContent>
            <div className="mb-[18px] h-3.5 w-[62%] animate-pulse rounded-full bg-muted" />
            <div className="mt-4 h-10 animate-pulse rounded-2xl bg-muted" />
            <div className="mt-4 h-10 animate-pulse rounded-2xl bg-muted" />
            <div className="mt-5 flex justify-end">
              <div className="h-9 w-[118px] animate-pulse rounded-lg bg-muted" />
            </div>
          </CardContent>
        </Card>
      )}

      {status === "invalid" && (
        <Card className="w-full py-0! gap-0!">
          <div
            role="alert"
            className="flex flex-col items-center gap-2 px-4 py-11 text-center"
          >
            <Link2Off
              className="size-5 text-muted-foreground opacity-80"
              aria-hidden="true"
            />
            <p className="text-[13.5px] font-medium">
              This invite link didn't work
            </p>
            <p className="text-xs text-muted-foreground">
              {deadEnd === "used"
                ? "You've already set your password. Sign in to finish setting up."
                : deadEnd === "network"
                  ? "Couldn't reach the server. Check your connection and reload the page."
                  : "This link didn't work. It may be invalid or expired. Ask an admin to send a new one."}
            </p>
          </div>
        </Card>
      )}

      {status === "ready" && (
        <Card className="w-full">
          <CardContent>
            <p className="mb-[18px] text-sm font-medium">
              Choose a password to finish joining
            </p>
            <form onSubmit={onSubmit} className="flex flex-col gap-4">
              <div className="flex flex-col gap-[7px]">
                <Label htmlFor="password" className="text-[13px] font-medium">
                  Password
                </Label>
                <Controller
                  name="newPassword"
                  control={control}
                  render={({ field, fieldState }) => (
                    <PasswordInput
                      {...field}
                      id="password"
                      variant="soft"
                      placeholder="At least 8 characters"
                      autoComplete="new-password"
                      aria-invalid={fieldState.invalid}
                    />
                  )}
                />
                {errors.newPassword?.message && (
                  <p role="alert" className="text-[13px] text-destructive">
                    {errors.newPassword.message}
                  </p>
                )}
              </div>

              <div className="flex flex-col gap-[7px]">
                <Label htmlFor="confirm" className="text-[13px] font-medium">
                  Confirm password
                </Label>
                <Controller
                  name="confirm"
                  control={control}
                  render={({ field, fieldState }) => (
                    <PasswordInput
                      {...field}
                      id="confirm"
                      variant="soft"
                      autoComplete="new-password"
                      aria-invalid={fieldState.invalid}
                    />
                  )}
                />
                {errors.confirm?.message && (
                  <p role="alert" className="text-[13px] text-destructive">
                    {errors.confirm.message}
                  </p>
                )}
              </div>

              {errors.root?.message && (
                <p role="alert" className="text-[13px] text-destructive">
                  {errors.root.message}
                </p>
              )}

              <p className="mt-3.5 text-xs text-muted-foreground">
                You&rsquo;ll sign in with this password next, then finish your
                profile.
              </p>

              <div className="mt-5 flex justify-end">
                <Button type="submit" disabled={isSubmitting}>
                  {isSubmitting ? "Saving…" : "Set password"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}
    </PageLayout>
  );
}
