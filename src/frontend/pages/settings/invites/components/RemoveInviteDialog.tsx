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
import { buttonVariants } from "@/frontend/components/ui/button";

type RemoveInviteDialogProps = {
  open: boolean;
  name: string;
  isRemoving: boolean;
  onConfirm: () => void;
  onClose: () => void;
};

export function RemoveInviteDialog({
  open,
  name,
  isRemoving,
  onConfirm,
  onClose
}: RemoveInviteDialogProps) {
  return (
    <AlertDialog
      open={open}
      onOpenChange={nextOpen => {
        if (!nextOpen && !isRemoving) {
          onClose();
        }
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Remove {name}?</AlertDialogTitle>
          <AlertDialogDescription>
            This deletes {name}&rsquo;s account and invite. They can be invited
            again later.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={isRemoving}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            className={buttonVariants({ variant: "destructive" })}
            disabled={isRemoving}
            onClick={e => {
              e.preventDefault();
              onConfirm();
            }}
          >
            {isRemoving ? "Removing…" : "Remove invite"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
