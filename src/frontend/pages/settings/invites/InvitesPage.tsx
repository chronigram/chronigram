import { useState, type FormEvent } from "react";

import { Mail } from "lucide-react";
import { z } from "zod";

import { useCreateInvite } from "@/frontend/api/invites/mutation/useCreateInvite";
import { useReissueInvite } from "@/frontend/api/invites/mutation/useReissueInvite";
import { useRemoveInvite } from "@/frontend/api/invites/mutation/useRemoveInvite";
import { usePendingInvites } from "@/frontend/api/invites/query/usePendingInvites";
import { PageHeader } from "@/frontend/components/layout/PageHeader";
import { PageLayout } from "@/frontend/components/layout/PageLayout";
import { Card } from "@/frontend/components/ui/card";
import { apiErrorMessage } from "@/frontend/lib/api-error";
import { copyToClipboard } from "@/frontend/lib/clipboard";
import { inviteLink } from "@/frontend/lib/invite-link";
import {
  nameSchema,
  normalizedEmailSchema,
  newPasswordSchema
} from "@/shared/users";

import { InviteForm, type InviteFormState } from "./components/InviteForm";
import {
  InviteHandoffDialog,
  type InviteHandoff
} from "./components/InviteHandoffDialog";
import { PendingInviteRow } from "./components/PendingInviteRow";
import { RemoveInviteDialog } from "./components/RemoveInviteDialog";

const tempPasswordSchema = z.preprocess(
  value => (value === "" ? undefined : value),
  newPasswordSchema.optional()
);

const inviteFormSchema = z.object({
  name: nameSchema,
  email: normalizedEmailSchema,
  password: tempPasswordSchema
});

const blankForm: InviteFormState = {
  name: "",
  email: "",
  role: "user",
  password: ""
};

type RemovingInvite = {
  userId: string;
  name: string;
};

export function InvitesPage() {
  const [form, setForm] = useState<InviteFormState>(blankForm);
  const [formError, setFormError] = useState<string | null>(null);
  const [handoff, setHandoff] = useState<InviteHandoff | null>(null);
  const [removing, setRemoving] = useState<RemovingInvite | null>(null);
  const [copied, setCopied] = useState(false);

  const pending = usePendingInvites();
  const createInvite = useCreateInvite();
  const reissueInvite = useReissueInvite();
  const removeInvite = useRemoveInvite();

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFormError(null);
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
      setHandoff({
        name: result.user.name,
        mode: result.invite ? "link" : "password",
        token: result.invite?.token
      });
      setForm(blankForm);
    } catch (error) {
      setFormError(apiErrorMessage(error, "Inviting failed."));
    }
  }

  async function onResend(userId: string, name: string) {
    setCopied(false);
    setFormError(null);
    try {
      const result = await reissueInvite.mutateAsync(userId);
      setHandoff({ name, mode: "link", token: result.token });
    } catch (error) {
      setFormError(apiErrorMessage(error, "Couldn't send a new link."));
    }
  }

  async function onRemove() {
    if (!removing) return;
    setFormError(null);
    try {
      await removeInvite.mutateAsync(removing.userId);
      setRemoving(null);
    } catch (error) {
      setFormError(apiErrorMessage(error, "Removing the invite failed."));
      setRemoving(null);
    }
  }

  async function copyLink() {
    if (!handoff?.token) return;
    const ok = await copyToClipboard(inviteLink(handoff.token));
    setCopied(ok);
  }

  function onCloseHandoff() {
    setHandoff(null);
    setCopied(false);
  }

  function onCloseRemove() {
    setRemoving(null);
  }

  const busy =
    createInvite.isPending || reissueInvite.isPending || removeInvite.isPending;

  return (
    <PageLayout
      header={
        <PageHeader
          title="Invites"
          showBackButton
          backFallback="/settings"
          trailing={
            pending.data && pending.data.total > 0 ? (
              <span className="text-xs text-muted-foreground">
                {pending.data.total} waiting
              </span>
            ) : undefined
          }
        />
      }
    >
      <div className="flex w-full flex-col gap-5">
        <InviteForm
          form={form}
          onChange={patch => setForm(f => ({ ...f, ...patch }))}
          onSubmit={onSubmit}
          busy={busy}
          error={formError}
        />

        <Card className="gap-0! py-0! overflow-hidden divide-y divide-border">
          {pending.isPending ? (
            <p className="px-4 py-3 text-sm text-muted-foreground">Loading…</p>
          ) : pending.data ? (
            pending.data.items.length === 0 ? (
              <div className="flex flex-col items-center gap-2 px-4 py-11 text-center">
                <Mail
                  className="size-5 text-muted-foreground opacity-80"
                  aria-hidden="true"
                />
                <p className="text-[13.5px] font-medium">
                  Nobody is waiting to join
                </p>
                <p className="text-xs text-muted-foreground">
                  Invitations appear here until first sign-in.
                </p>
              </div>
            ) : (
              pending.data.items.map(invite => (
                <PendingInviteRow
                  key={invite.userId}
                  invite={invite}
                  busy={busy}
                  onResend={() => onResend(invite.userId, invite.name)}
                  onRemove={() =>
                    setRemoving({ userId: invite.userId, name: invite.name })
                  }
                />
              ))
            )
          ) : (
            <p className="px-4 py-3 text-sm text-muted-foreground">
              Couldn&rsquo;t load invites.
            </p>
          )}
        </Card>

        <InviteHandoffDialog
          open={handoff !== null}
          handoff={handoff}
          copied={copied}
          onCopy={copyLink}
          onClose={onCloseHandoff}
        />

        <RemoveInviteDialog
          open={removing !== null}
          name={removing?.name ?? ""}
          isRemoving={removeInvite.isPending}
          onConfirm={onRemove}
          onClose={onCloseRemove}
        />
      </div>
    </PageLayout>
  );
}
