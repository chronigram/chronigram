import { useState, type SubmitEvent } from "react";

import { useLocation, useNavigate, useSearchParams } from "react-router";

import { signIn } from "@/frontend/api/auth";
import { PageLayout } from "@/frontend/components/layout/PageLayout";
import { Button } from "@/frontend/components/ui/button";
import { Card, CardContent } from "@/frontend/components/ui/card";
import { Input } from "@/frontend/components/ui/input";
import { Label } from "@/frontend/components/ui/label";
import { PasswordInput } from "@/frontend/components/ui/password-input";
import { isDemo, isDevServer } from "@/frontend/lib/env";
import { BOOTSTRAP_ADMIN_EMAIL } from "@/shared/bootstrap";
import { normalizedEmailSchema } from "@/shared/users";

export function SignInPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const from = (location.state as { from?: { pathname: string } })?.from
    ?.pathname;

  const inviteEmail = searchParams.get("email");
  const justAccepted = searchParams.get("accepted") !== null;

  const [email, setEmail] = useState(
    inviteEmail ?? (isDevServer || isDemo ? BOOTSTRAP_ADMIN_EMAIL : "")
  );
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function onSubmit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const parsedEmail = normalizedEmailSchema.safeParse(email);
    if (!parsedEmail.success) {
      setError(
        parsedEmail.error.issues[0]?.message ?? "A valid email is required."
      );
      return;
    }
    setSubmitting(true);
    const res = await signIn.email({ email: parsedEmail.data, password });
    setSubmitting(false);
    if (res.error) {
      setError(res.error.message ?? "Sign-in failed");
      return;
    }
    navigate(from ?? "/", { replace: true });
  }

  return (
    <PageLayout centered className="max-w-sm">
      <section className="text-center flex flex-col items-center gap-y-6 mb-6">
        <div>
          <img src="apple-touch-icon.png" alt="Chronigram logo" width={32} />
        </div>
        <div>
          <div className="text-2xl font-bold">Welcome back</div>
          <small className="text-muted-foreground">
            Sign in to continue your journey
          </small>
        </div>
      </section>
      <Card className="w-full bg-transparent shadow-none">
        <CardContent className="bg-transparent">
          {justAccepted && (
            <p className="mb-4 rounded-md border border-primary/30 bg-primary/10 p-3 text-sm">
              Password set — sign in with the password you just chose.
            </p>
          )}
          <form onSubmit={onSubmit} className="flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              <Label htmlFor="email">Email</Label>
              <Input
                id="email"
                type="email"
                value={email}
                onChange={e => setEmail(e.target.value)}
                required
                autoComplete="email"
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="password">Password</Label>
              <PasswordInput
                id="password"
                value={password}
                onChange={e => setPassword(e.target.value)}
                required
                autoComplete="current-password"
              />
            </div>
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            <Button type="submit" disabled={submitting}>
              {submitting ? "Signing in…" : "Sign in"}
            </Button>
          </form>
        </CardContent>
      </Card>
    </PageLayout>
  );
}
