import { useState, type SubmitEvent } from "react";

import { useNavigate, useSearchParams } from "react-router";

import { useAcceptInvite } from "@/frontend/api/invites/mutation/useAcceptInvite";
import { useInviteVerification } from "@/frontend/api/invites/query/useInviteVerification";
import { PageLayout } from "@/frontend/components/layout/PageLayout";
import { Button } from "@/frontend/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle
} from "@/frontend/components/ui/card";
import { Label } from "@/frontend/components/ui/label";
import { PasswordInput } from "@/frontend/components/ui/password-input";
import {
  PASSWORD_MIN_LENGTH,
  PASSWORD_MIN_LENGTH_MESSAGE
} from "@/shared/users";

export function AcceptInvitePage() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get("token");
  const { data: preview, isPending, error } = useInviteVerification(token);
  const acceptInvite = useAcceptInvite();
  const navigate = useNavigate();

  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  const checking = Boolean(token) && isPending;
  const invalid =
    !checking && (!token || Boolean(error) || preview === undefined);

  async function onSubmit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    setFormError(null);
    if (password.length < PASSWORD_MIN_LENGTH) {
      setFormError(PASSWORD_MIN_LENGTH_MESSAGE);
      return;
    }
    if (password !== confirm) {
      setFormError("Passwords do not match.");
      return;
    }
    const result = await acceptInvite.mutateAsync({
      token: token!,
      newPassword: password
    });
    navigate(`/sign-in?email=${encodeURIComponent(result.email)}&accepted=1`, {
      replace: true
    });
  }

  return (
    <PageLayout centered className="max-w-sm">
      <Card className="w-full">
        {!invalid && (
          <CardHeader>
            <CardTitle>You&rsquo;re invited</CardTitle>
            <CardDescription>
              {preview
                ? `Set a password for ${preview.email} to finish joining.`
                : "Set your password to finish joining."}
            </CardDescription>
          </CardHeader>
        )}
        <CardContent>
          {checking ? (
            <p className="text-sm text-muted-foreground">Checking invite…</p>
          ) : invalid ? (
            <p role="alert" className="text-sm text-destructive">
              This invite link is invalid, expired, or already used. Ask an
              admin to send you a new one.
            </p>
          ) : (
            <form onSubmit={onSubmit} className="flex flex-col gap-4">
              <div className="flex flex-col gap-2">
                <Label htmlFor="password">Password</Label>
                <PasswordInput
                  id="password"
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  required
                  minLength={PASSWORD_MIN_LENGTH}
                  autoComplete="new-password"
                  placeholder="At least 8 characters"
                />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="confirm">Confirm password</Label>
                <PasswordInput
                  id="confirm"
                  value={confirm}
                  onChange={e => setConfirm(e.target.value)}
                  required
                  autoComplete="new-password"
                />
              </div>
              {formError && (
                <p role="alert" className="text-sm text-destructive">
                  {formError}
                </p>
              )}
              {acceptInvite.isError && (
                <p role="alert" className="text-sm text-destructive">
                  {acceptInvite.error.message ??
                    "Setting your password failed."}
                </p>
              )}
              <Button type="submit" disabled={acceptInvite.isPending}>
                {acceptInvite.isPending ? "Saving…" : "Set password"}
              </Button>
              <p className="text-xs text-muted-foreground">
                Next: sign in with your email and the password you just chose,
                then finish your profile.
              </p>
            </form>
          )}
        </CardContent>
      </Card>
    </PageLayout>
  );
}
