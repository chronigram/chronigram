import { useEffect, useRef, useState, type SubmitEvent } from "react";

import { Check } from "lucide-react";
import { useLocation, useNavigate, useSearchParams } from "react-router";

import { signIn } from "@/frontend/api/auth";
import { PageLayout } from "@/frontend/components/layout/PageLayout";
import { Button } from "@/frontend/components/ui/button";
import { Input } from "@/frontend/components/ui/input";
import { PasswordInput } from "@/frontend/components/ui/password-input";
import { isDemo, isDevServer } from "@/frontend/lib/env";
import { BOOTSTRAP_ADMIN_EMAIL } from "@/shared/bootstrap";
import { normalizedEmailSchema } from "@/shared/users";

const SUBLINES = [
  "Sign in to continue your journey",
  "Your timeline is waiting",
  "Come see what you missed",
  "New moments await"
] as const;

export function SignInPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const from = (location.state as { from?: { pathname: string } })?.from
    ?.pathname;

  const inviteEmail = searchParams.get("email");
  const justAccepted = searchParams.get("accepted") !== null;

  const [subline] = useState(
    () => SUBLINES[Math.floor(Math.random() * SUBLINES.length)]
  );

  const [email, setEmail] = useState(
    inviteEmail ?? (isDevServer || isDemo ? BOOTSTRAP_ADMIN_EMAIL : "")
  );
  const [password, setPassword] = useState("");
  const [emailError, setEmailError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const passwordRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (inviteEmail) passwordRef.current?.focus();
  }, [inviteEmail]);

  async function onSubmit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    setEmailError(null);
    setPasswordError(null);
    const parsedEmail = normalizedEmailSchema.safeParse(email);
    if (!parsedEmail.success) {
      setEmailError(
        parsedEmail.error.issues[0]?.message ?? "A valid email is required."
      );
      return;
    }
    setSubmitting(true);
    const res = await signIn.email({ email: parsedEmail.data, password });
    setSubmitting(false);
    if (res.error) {
      setPasswordError(res.error.message ?? "Sign-in failed");
      return;
    }
    navigate(from ?? "/", { replace: true });
  }

  return (
    <PageLayout centered className="max-w-sm">
      <section className="text-center flex flex-col items-center gap-y-6 mb-6">
        <div>
          <img
            src="/apple-touch-icon.png"
            alt=""
            aria-hidden="true"
            width={32}
            height={32}
          />
        </div>
        <div>
          <h1 className="text-2xl font-bold [overflow-wrap:anywhere]">
            Welcome back
          </h1>
          <small className="text-muted-foreground [overflow-wrap:anywhere]">
            {subline}
          </small>
        </div>
      </section>

      {justAccepted && (
        <div
          role="status"
          className="mb-4 flex items-start gap-2.5 rounded-xl border border-primary/20 bg-primary/10 px-3.5 py-3 text-[13.5px] leading-relaxed"
        >
          <Check
            className="mt-0.5 size-4 shrink-0 text-primary"
            strokeWidth={2.5}
            aria-hidden="true"
          />
          <span>Password set. Sign in with the password you just chose.</span>
        </div>
      )}

      <form noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
        <div className="flex flex-col gap-[7px]">
          <Input
            id="email"
            type="email"
            variant="tonal"
            value={email}
            onChange={e => {
              setEmail(e.target.value);
              setEmailError(null);
              setPasswordError(null);
            }}
            placeholder="Email"
            aria-label="Email"
            autoComplete="email"
            aria-invalid={emailError != null || passwordError != null}
          />
          {emailError && (
            <p role="alert" className="text-[13px] text-destructive">
              {emailError}
            </p>
          )}
        </div>
        <div className="flex flex-col gap-[7px]">
          <PasswordInput
            ref={passwordRef}
            id="password"
            variant="tonal"
            value={password}
            onChange={e => {
              setPassword(e.target.value);
              setPasswordError(null);
            }}
            placeholder="Password"
            aria-label="Password"
            autoComplete="current-password"
            aria-invalid={passwordError != null}
          />
          {passwordError && (
            <p role="alert" className="text-[13px] text-destructive">
              {passwordError}
            </p>
          )}
        </div>
        <div className="mt-5 flex justify-end">
          <Button type="submit" disabled={submitting}>
            {submitting ? "Signing in…" : "Sign in"}
          </Button>
        </div>
      </form>
    </PageLayout>
  );
}
