import { useState } from "react";

import { Link } from "react-router";

import type { Member } from "@/backend/modules/members/model";
import { useRemoveMember } from "@/frontend/api/members/mutation/useRemoveMember";
import { useResetMemberPassword } from "@/frontend/api/members/mutation/useResetMemberPassword";
import { useUpdateMember } from "@/frontend/api/members/mutation/useUpdateMember";
import { useMembers } from "@/frontend/api/members/query/useMembers";
import { useUser } from "@/frontend/api/users/query/useUser";
import { PageHeader } from "@/frontend/components/layout/PageHeader";
import { PageLayout } from "@/frontend/components/layout/PageLayout";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle
} from "@/frontend/components/ui/alert-dialog";
import { Button, buttonVariants } from "@/frontend/components/ui/button";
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
import { apiErrorMessage } from "@/frontend/lib/api-error";
import { generatePassword } from "@/frontend/lib/password";
import { isOwnProfile } from "@/frontend/lib/user";
import { newPasswordSchema } from "@/shared/users";

type ResettingMember = {
  userId: string;
  name: string;
};

type RemovingMember = {
  userId: string;
  name: string;
};

type IssuedReset = {
  name: string;
  password: string;
};

export function MembersPage() {
  const [formError, setFormError] = useState<string | null>(null);
  const [resetting, setResetting] = useState<ResettingMember | null>(null);
  const [resetPassword, setResetPassword] = useState("");
  const [issuedReset, setIssuedReset] = useState<IssuedReset | null>(null);
  const [copied, setCopied] = useState(false);
  const [removing, setRemoving] = useState<RemovingMember | null>(null);

  const { data: me } = useUser();
  const members = useMembers();
  const updateMember = useUpdateMember();
  const resetMemberPassword = useResetMemberPassword();
  const removeMember = useRemoveMember();

  const busy =
    updateMember.isPending ||
    resetMemberPassword.isPending ||
    removeMember.isPending;
  const passwordValid = newPasswordSchema.safeParse(resetPassword).success;

  async function onRoleChange(member: Member, role: "admin" | "user") {
    if (member.role === role) return;
    setFormError(null);
    try {
      await updateMember.mutateAsync({ userId: member.userId, role });
    } catch (error) {
      setFormError(apiErrorMessage(error, "Changing the role failed."));
    }
  }

  async function onReset() {
    if (!resetting || !passwordValid) return;
    try {
      await resetMemberPassword.mutateAsync({
        userId: resetting.userId,
        password: resetPassword
      });
      setIssuedReset({ name: resetting.name, password: resetPassword });
      setResetPassword("");
      setCopied(false);
    } catch (error) {
      setFormError(apiErrorMessage(error, "Resetting the password failed."));
    }
  }

  // The dialog closes itself on confirm; errors surface through formError
  // like onRoleChange, and a failed removal keeps the member listed.
  async function onRemove() {
    if (!removing) return;
    try {
      await removeMember.mutateAsync(removing.userId);
    } catch (error) {
      setFormError(apiErrorMessage(error, "Removing the member failed."));
    }
  }

  async function copyPassword() {
    if (!issuedReset) return;
    try {
      await navigator.clipboard.writeText(issuedReset.password);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <PageLayout header={<PageHeader title="Members" />}>
      <div className="flex w-full flex-col gap-4">
        {issuedReset && (
          <Card className="w-full">
            <CardHeader>
              <CardTitle>Temp password set</CardTitle>
              <CardDescription>
                Share it with {issuedReset.name} privately. They&rsquo;ll be
                asked to choose their own password at next sign-in.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-2">
              <Input readOnly value={issuedReset.password} />
              <Button type="button" variant="secondary" onClick={copyPassword}>
                {copied ? "Copied!" : "Copy password"}
              </Button>
            </CardContent>
          </Card>
        )}

        <Card className="w-full">
          <CardHeader>
            <CardTitle>Everyone on this timeline</CardTitle>
            <CardDescription>
              Change roles or reset passwords. Pending invitees are managed on
              the Invites page.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {formError && (
              <p role="alert" className="text-sm text-destructive">
                {formError}
              </p>
            )}
            {members.isPending ? (
              <p className="text-sm text-muted-foreground">Loading…</p>
            ) : members.data ? (
              members.data.items.map(member => (
                <div
                  key={member.userId}
                  className="flex flex-col gap-2 rounded-md border p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">
                        {member.name}
                        {isOwnProfile(me?.id, member.userId) ? " (you)" : ""}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        {member.email}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center justify-end gap-1">
                      {member.role === "admin" && (
                        <span className="rounded-full bg-muted px-2 py-0.5 text-xs">
                          Admin
                        </span>
                      )}
                      {member.isBootstrap && (
                        <span className="rounded-full bg-muted px-2 py-0.5 text-xs">
                          Bootstrap
                        </span>
                      )}
                      {member.status === "pending" && (
                        <span className="rounded-full bg-muted px-2 py-0.5 text-xs">
                          Waiting to join
                        </span>
                      )}
                      {member.status === "reset_pending" && (
                        <span className="rounded-full bg-muted px-2 py-0.5 text-xs">
                          Password reset pending
                        </span>
                      )}
                    </div>
                  </div>
                  {member.isBootstrap ? (
                    <p className="text-xs text-muted-foreground">
                      The built-in emergency admin. Its role and password are
                      managed on the server.
                    </p>
                  ) : member.status === "pending" ? (
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs text-muted-foreground">
                        Finish their invite first.
                      </p>
                      <Link
                        to="../invites"
                        className={buttonVariants({
                          variant: "ghost",
                          size: "sm"
                        })}
                      >
                        Invites
                      </Link>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-2">
                      <Select
                        value={member.role}
                        onValueChange={role =>
                          onRoleChange(member, role as "admin" | "user")
                        }
                        disabled={busy}
                      >
                        <SelectTrigger
                          aria-label={`Role for ${member.name}`}
                          className="w-28"
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="user">Member</SelectItem>
                          <SelectItem value="admin">Admin</SelectItem>
                        </SelectContent>
                      </Select>
                      <div className="flex shrink-0 items-center gap-1">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="text-destructive hover:text-destructive"
                          disabled={busy}
                          onClick={() => {
                            setIssuedReset(null);
                            setCopied(false);
                            setResetPassword("");
                            setResetting({
                              userId: member.userId,
                              name: member.name
                            });
                          }}
                        >
                          Reset password
                        </Button>
                        {!isOwnProfile(me?.id, member.userId) && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="text-destructive hover:text-destructive"
                            disabled={busy}
                            onClick={() =>
                              setRemoving({
                                userId: member.userId,
                                name: member.name
                              })
                            }
                          >
                            Remove
                          </Button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              ))
            ) : (
              <p className="text-sm text-muted-foreground">
                Couldn&rsquo;t load members.
              </p>
            )}
          </CardContent>
        </Card>

        <AlertDialog
          open={resetting !== null}
          onOpenChange={open => {
            if (!open) setResetting(null);
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>
                Reset {resetting?.name}&rsquo;s password
              </AlertDialogTitle>
              <AlertDialogDescription>
                Set a temporary password and share it privately. They&rsquo;ll
                choose their own at next sign-in.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <div className="flex flex-col gap-2">
              <Label htmlFor="reset-password-input">Temporary password</Label>
              <div className="flex items-center gap-2">
                <PasswordInput
                  id="reset-password-input"
                  value={resetPassword}
                  onChange={e => setResetPassword(e.target.value)}
                  autoComplete="new-password"
                  placeholder="At least 8 characters"
                />
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setResetPassword(generatePassword())}
                >
                  Generate
                </Button>
              </div>
            </div>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                disabled={!passwordValid || resetMemberPassword.isPending}
                onClick={onReset}
              >
                {resetMemberPassword.isPending
                  ? "Setting…"
                  : "Set temp password"}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        <AlertDialog
          open={removing !== null}
          onOpenChange={open => {
            if (!open) setRemoving(null);
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Remove {removing?.name}?</AlertDialogTitle>
              <AlertDialogDescription>
                This permanently deletes {removing?.name}&rsquo;s account —
                their posts, photos, and comments are removed from the timeline.
                This can&rsquo;t be undone, but they can be invited again later.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                className={buttonVariants({ variant: "destructive" })}
                disabled={removeMember.isPending}
                onClick={onRemove}
              >
                {removeMember.isPending ? "Removing…" : "Remove member"}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </PageLayout>
  );
}
