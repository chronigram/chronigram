import { useState } from "react";

import { Link } from "react-router";

import type { Member, MemberRole } from "@/backend/modules/members/model";
import { useRemoveMember } from "@/frontend/api/members/mutation/useRemoveMember";
import { useResetMemberPassword } from "@/frontend/api/members/mutation/useResetMemberPassword";
import { useUpdateMember } from "@/frontend/api/members/mutation/useUpdateMember";
import { useMembers } from "@/frontend/api/members/query/useMembers";
import { useUser } from "@/frontend/api/users/query/useUser";
import { PageHeader } from "@/frontend/components/layout/PageHeader";
import { PageLayout } from "@/frontend/components/layout/PageLayout";
import { Button } from "@/frontend/components/ui/button";
import { Card } from "@/frontend/components/ui/card";
import { apiErrorMessage } from "@/frontend/lib/api-error";
import { copyToClipboard } from "@/frontend/lib/clipboard";
import { isOwnProfile } from "@/frontend/lib/user";
import { newPasswordSchema } from "@/shared/users";

import { MemberRow } from "./components/MemberRow";
import { RemoveMemberDialog } from "./components/RemoveMemberDialog";
import {
  type IssuedReset,
  ResetPasswordDialog
} from "./components/ResetPasswordDialog";

type ResettingMember = {
  userId: string;
  name: string;
};

type RemovingMember = {
  userId: string;
  name: string;
};

export function MembersPage() {
  const [formError, setFormError] = useState<string | null>(null);
  const [resetting, setResetting] = useState<ResettingMember | null>(null);
  const [resetPassword, setResetPassword] = useState("");
  const [resetError, setResetError] = useState<string | null>(null);
  const [issued, setIssued] = useState<IssuedReset | null>(null);
  const [copied, setCopied] = useState(false);
  const [removing, setRemoving] = useState<RemovingMember | null>(null);
  const [removeError, setRemoveError] = useState<string | null>(null);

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

  async function onRoleChange(member: Member, role: MemberRole) {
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
    setResetError(null);
    try {
      await resetMemberPassword.mutateAsync({
        userId: resetting.userId,
        password: resetPassword
      });
      setIssued({ name: resetting.name, password: resetPassword });
      setCopied(false);
    } catch (error) {
      setResetError(apiErrorMessage(error, "Resetting the password failed."));
    }
  }

  async function onCopyPassword() {
    if (!issued) return;
    const ok = await copyToClipboard(issued.password);
    setCopied(ok);
  }

  function onCloseReset() {
    setResetting(null);
    setIssued(null);
    setResetPassword("");
    setResetError(null);
    setCopied(false);
  }

  async function onRemove() {
    if (!removing) return;
    setRemoveError(null);
    try {
      await removeMember.mutateAsync(removing.userId);
      setRemoving(null);
    } catch (error) {
      setRemoveError(apiErrorMessage(error, "Removing the member failed."));
    }
  }

  function onCloseRemove() {
    setRemoving(null);
    setRemoveError(null);
  }

  return (
    <PageLayout
      header={
        <PageHeader
          title="Members"
          showBackButton
          backFallback="/settings"
          trailing={
            members.data ? (
              <span className="text-xs text-muted-foreground">
                {members.data.total} members
              </span>
            ) : undefined
          }
        />
      }
    >
      <div className="flex w-full flex-col gap-4">
        {formError && (
          <p role="alert" className="text-sm text-destructive">
            {formError}
          </p>
        )}

        <Card className="gap-0! py-0! overflow-hidden divide-y divide-border">
          {members.isPending ? (
            <p className="px-4 py-3 text-sm text-muted-foreground">Loading…</p>
          ) : members.data ? (
            members.data.items.map(member => (
              <MemberRow
                key={member.userId}
                member={member}
                isSelf={isOwnProfile(me?.id, member.userId)}
                busy={busy}
                onRoleChange={role => onRoleChange(member, role)}
                onResetPassword={() => {
                  setResetError(null);
                  setResetPassword("");
                  setIssued(null);
                  setCopied(false);
                  setResetting({
                    userId: member.userId,
                    name: member.name
                  });
                }}
                onRemove={() => {
                  setRemoveError(null);
                  setRemoving({
                    userId: member.userId,
                    name: member.name
                  });
                }}
              />
            ))
          ) : (
            <p className="px-4 py-3 text-sm text-muted-foreground">
              Couldn&rsquo;t load members.
            </p>
          )}
        </Card>

        <div className="flex flex-col items-center gap-3.5 pt-0.5">
          <Button
            asChild
            variant="outline"
            className="h-[34px] rounded-full! px-5 text-[13px] font-medium border-primary/35! text-primary! hover:border-primary/55! hover:bg-primary/10!"
          >
            <Link to="../invites">Invite someone</Link>
          </Button>
        </div>

        <ResetPasswordDialog
          open={resetting !== null || issued !== null}
          name={resetting?.name ?? issued?.name ?? ""}
          password={resetPassword}
          onPasswordChange={setResetPassword}
          issued={issued}
          copied={copied}
          onCopy={onCopyPassword}
          isSubmitting={resetMemberPassword.isPending}
          error={resetError}
          onSubmit={onReset}
          onClose={onCloseReset}
        />

        <RemoveMemberDialog
          open={removing !== null}
          name={removing?.name ?? ""}
          isRemoving={removeMember.isPending}
          error={removeError}
          onConfirm={onRemove}
          onClose={onCloseRemove}
        />
      </div>
    </PageLayout>
  );
}
