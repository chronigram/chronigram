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

type RemoveMemberDialogProps = {
  open: boolean;
  name: string;
  isRemoving: boolean;
  error: string | null;
  onConfirm: () => void;
  onClose: () => void;
};

export function RemoveMemberDialog({
  open,
  name,
  isRemoving,
  error,
  onConfirm,
  onClose
}: RemoveMemberDialogProps) {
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
            This permanently deletes {name}&rsquo;s account — their posts,
            photos, and comments are removed from the timeline. This can&rsquo;t
            be undone, but they can be invited again later.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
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
            {isRemoving ? "Removing…" : "Remove member"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
