import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle
} from "@/frontend/components/ui/alert-dialog";
import { Button } from "@/frontend/components/ui/button";
import { Input } from "@/frontend/components/ui/input";
import { inviteLink } from "@/frontend/lib/invite-link";
import { INVITE_TTL_MS } from "@/shared/invites";

export type InviteHandoff = {
  name: string;
  mode: "link" | "password";
  token?: string;
};

type InviteHandoffDialogProps = {
  open: boolean;
  handoff: InviteHandoff | null;
  copied: boolean;
  onCopy: () => void;
  onClose: () => void;
};

export function InviteHandoffDialog({
  open,
  handoff,
  copied,
  onCopy,
  onClose
}: InviteHandoffDialogProps) {
  const isLink = handoff?.mode === "link";
  const ttlDays = Math.round(INVITE_TTL_MS / 86_400_000);

  return (
    <AlertDialog
      open={open}
      onOpenChange={nextOpen => {
        if (!nextOpen) onClose();
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {isLink ? "Invite link ready" : "Temp password set"}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {isLink
              ? `Share it with ${handoff?.name}. Works once, expires in ${ttlDays} days.`
              : `Share it with ${handoff?.name} privately. They'll choose their own at first sign-in.`}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {isLink && handoff?.token && (
          <div className="flex items-center gap-2">
            <Input readOnly value={inviteLink(handoff.token)} />
            <Button type="button" variant="secondary" onClick={onCopy}>
              {copied ? "Copied!" : "Copy"}
            </Button>
          </div>
        )}
        <AlertDialogFooter>
          <AlertDialogAction onClick={onClose}>Done</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
