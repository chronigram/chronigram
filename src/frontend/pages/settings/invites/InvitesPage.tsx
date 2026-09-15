import { useState, type SubmitEvent } from "react";

import { z } from "zod";

import { useCreateInvite } from "@/frontend/api/invites/mutation/useCreateInvite";
import { useReissueInvite } from "@/frontend/api/invites/mutation/useReissueInvite";
import { usePendingInvites } from "@/frontend/api/invites/query/usePendingInvites";
import { PageHeader } from "@/frontend/components/layout/PageHeader";
import { PageLayout } from "@/frontend/components/layout/PageLayout";
import { Button } from "@/frontend/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle
} from "@/frontend/components/ui/card";
import { Input } from "@/frontend/components/ui/input";
import { Label } from "@/frontend/components/ui/label";
import { PasswordInput } from "@/frontend/components/ui/password-input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from "@/frontend/components/ui/select";
import { inviteLink } from "@/frontend/lib/invite-link";
import { INVITE_TTL_MS } from "@/shared/invites";
import {
  nameSchema,
  normalizedEmailSchema,
  newPasswordSchema,
  PASSWORD_MIN_LENGTH
} from "@/shared/users";

const tempPasswordSchema = z.preprocess(
  value => (value === "" ? undefined : value),
  newPasswordSchema.optional()
);

const inviteFormSchema = z.object({
  name: nameSchema,
  email: normalizedEmailSchema,
  password: tempPasswordSchema
});

type InviteFormState = {
  name: string;
  email: string;
  role: "user" | "admin";
  password: string;
};

const blankForm: InviteFormState = {
  name: "",
  email: "",
  role: "user",
  password: ""
};

type IssuedInvite = { token: string; expiresAt: string };

function inviteErrorMessage(error: unknown): string {
  const body = (
    error as {
      value?: {
        message?: string;
        violations?: { field: string; message: string }[];
      };
    }
  )?.value;
  return body?.violations?.[0]?.message ?? body?.message ?? "Inviting failed.";
}

export function InvitesPage() {
  const [form, setForm] = useState<InviteFormState>(blankForm);
  const [formError, setFormError] = useState<string | null>(null);
  const [issued, setIssued] = useState<IssuedInvite | null>(null);
  const [issuedFor, setIssuedFor] = useState<{
    name: string;
    mode: "link" | "password";
  } | null>(null);
  const [copied, setCopied] = useState(false);

  const pending = usePendingInvites();
  const createInvite = useCreateInvite();
  const reissueInvite = useReissueInvite();

  async function onSubmit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    setFormError(null);
    setIssued(null);
    setIssuedFor(null);
    setCopied(false);

    const parsed = inviteFormSchema.safeParse(form);
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? "Check the form.");
      return;
    }

    try {
      const result = await createInvite.mutateAsync({
        name: parsed.data.name,
        email: parsed.data.email,
        role: form.role,
        ...(parsed.data.password ? { password: parsed.data.password } : {})
      });
      if (result.invite) setIssued(result.invite);
      setIssuedFor({
        name: result.user.name,
        mode: result.invite ? "link" : "password"
      });
      setForm(blankForm);
    } catch (error) {
      setFormError(inviteErrorMessage(error));
    }
  }

  async function onResend(userId: string, name: string) {
    setCopied(false);
    try {
      const token = await reissueInvite.mutateAsync(userId);
      setIssued(token);
      setIssuedFor({ name, mode: "link" });
    } catch (error) {
      setFormError(inviteErrorMessage(error));
    }
  }

  async function copyLink() {
    if (!issued) return;
    try {
      await navigator.clipboard.writeText(inviteLink(issued.token));
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  const busy = createInvite.isPending || reissueInvite.isPending;

  return (
    <PageLayout header={<PageHeader title="Invites" />} className="max-w-md">
      <div className="flex w-full flex-col gap-4">
        <Card className="w-full">
          <CardHeader>
            <CardTitle>Invite a member</CardTitle>
            <CardDescription>
              Leave the password blank to share an invite link, or set a
              temporary password they&rsquo;ll change at first sign-in.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={onSubmit} className="flex flex-col gap-4">
              <div className="flex flex-col gap-2">
                <Label htmlFor="invite-name">Name</Label>
                <Input
                  id="invite-name"
                  value={form.name}
                  onChange={e => setForm({ ...form, name: e.target.value })}
                  required
                  minLength={2}
                  maxLength={100}
                />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="invite-email">Email</Label>
                <Input
                  id="invite-email"
                  type="email"
                  value={form.email}
                  onChange={e => setForm({ ...form, email: e.target.value })}
                  required
                  autoComplete="off"
                />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="invite-role">Role</Label>
                <Select
                  value={form.role}
                  onValueChange={value =>
                    setForm({ ...form, role: value as InviteFormState["role"] })
                  }
                >
                  <SelectTrigger id="invite-role" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="user">Member</SelectItem>
                    <SelectItem value="admin">Admin</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="invite-password">
                  Temporary password (optional)
                </Label>
                <PasswordInput
                  id="invite-password"
                  value={form.password}
                  onChange={e => setForm({ ...form, password: e.target.value })}
                  minLength={PASSWORD_MIN_LENGTH}
                  autoComplete="new-password"
                  placeholder="Blank = share an invite link"
                />
              </div>
              {formError && (
                <p role="alert" className="text-sm text-destructive">
                  {formError}
                </p>
              )}
              <Button type="submit" disabled={busy}>
                {busy ? "Inviting…" : "Invite"}
              </Button>
            </form>
          </CardContent>
        </Card>

        {issuedFor && (
          <Card className="w-full">
            <CardHeader>
              <CardTitle>
                {issuedFor.mode === "link"
                  ? "Invite link ready"
                  : "Password set"}
              </CardTitle>
              <CardDescription>
                {issuedFor.mode === "link"
                  ? `Share this link with ${issuedFor.name} — any channel works. It works once and expires in ${Math.round(INVITE_TTL_MS / 86_400_000)} days.`
                  : `Tell ${issuedFor.name} the temporary password privately. They'll be asked to choose their own at first sign-in.`}
              </CardDescription>
            </CardHeader>
            {issued && (
              <CardContent className="flex flex-col gap-2">
                <Input readOnly value={inviteLink(issued.token)} />
                <Button type="button" variant="secondary" onClick={copyLink}>
                  {copied ? "Copied!" : "Copy link"}
                </Button>
              </CardContent>
            )}
          </Card>
        )}

        <Card className="w-full">
          <CardHeader>
            <CardTitle>Waiting to join</CardTitle>
            <CardDescription>
              Members who haven&rsquo;t finished their first sign-in.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {pending.isPending ? (
              <p className="text-sm text-muted-foreground">Loading…</p>
            ) : pending.data && pending.data.items.length > 0 ? (
              pending.data.items.map(item => {
                const expired =
                  item.expiresAt !== undefined &&
                  new Date(item.expiresAt).getTime() <= Date.now();
                return (
                  <div
                    key={item.userId}
                    className="flex flex-col gap-1 rounded-md border p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">
                          {item.name}
                        </p>
                        <p className="truncate text-xs text-muted-foreground">
                          {item.email}
                        </p>
                      </div>
                      <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-xs">
                        {item.mode === "link" ? "Invite link" : "Temp password"}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs text-muted-foreground">
                        {item.mode === "password"
                          ? "Signs in with the temporary password"
                          : expired
                            ? "Link expired"
                            : item.expiresAt
                              ? `Link expires ${new Date(item.expiresAt).toLocaleString()}`
                              : "No active link"}
                      </p>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={busy}
                        onClick={() => onResend(item.userId, item.name)}
                      >
                        {item.mode === "link" ? "New link" : "Send link"}
                      </Button>
                    </div>
                  </div>
                );
              })
            ) : (
              <p className="text-sm text-muted-foreground">
                Nobody is waiting. Invite someone above.
              </p>
            )}
          </CardContent>
        </Card>
      </div>
    </PageLayout>
  );
}
