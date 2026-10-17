import { useNavigate } from "react-router";

import { signOut } from "@/frontend/api/auth";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger
} from "@/frontend/components/ui/alert-dialog";
import { Button } from "@/frontend/components/ui/button";

export function SignOutSection() {
  const navigate = useNavigate();

  return (
    <div className="flex flex-col items-center gap-3.5 pt-0.5">
      <AlertDialog>
        <AlertDialogTrigger asChild>
          <Button
            variant="outline"
            className="h-[34px] rounded-full! px-5 text-[13px] font-medium border-destructive/35! text-destructive! hover:border-destructive/55! hover:bg-destructive/10! hover:text-destructive!"
          >
            Sign out
          </Button>
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Sign out?</AlertDialogTitle>
            <AlertDialogDescription>
              You can sign back in anytime.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive! text-destructive-foreground! hover:bg-destructive/90!"
              onClick={async () => {
                await signOut();
                navigate("/sign-in", { replace: true });
              }}
            >
              Sign out
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
