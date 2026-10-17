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
import { Button } from "@/frontend/components/ui/button";
import { Input } from "@/frontend/components/ui/input";
import { Label } from "@/frontend/components/ui/label";
import { PasswordInput } from "@/frontend/components/ui/password-input";
import { generatePassword } from "@/frontend/lib/password";
import { newPasswordSchema } from "@/shared/users";

export type IssuedReset = {
  name: string;
  password: string;
};

type ResetPasswordDialogProps = {
  open: boolean;
  name: string;
  password: string;
  onPasswordChange: (password: string) => void;
  issued: IssuedReset | null;
  copied: boolean;
  onCopy: () => void;
  isSubmitting: boolean;
  error: string | null;
  onSubmit: () => void;
  onClose: () => void;
};

export function ResetPasswordDialog({
  open,
  name,
  password,
  onPasswordChange,
  issued,
  copied,
  onCopy,
  isSubmitting,
  error,
  onSubmit,
  onClose
}: ResetPasswordDialogProps) {
  const passwordValid = newPasswordSchema.safeParse(password).success;

  return (
    <AlertDialog
      open={open}
      onOpenChange={nextOpen => {
        if (!nextOpen && !isSubmitting) {
          onClose();
        }
      }}
    >
      <AlertDialogContent>
        {issued ? (
          <>
            <AlertDialogHeader>
              <AlertDialogTitle>Temp password set</AlertDialogTitle>
              <AlertDialogDescription>
                Share it with {issued.name} privately.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <div className="flex items-center gap-2">
              <Input readOnly value={issued.password} />
              <Button type="button" variant="secondary" onClick={onCopy}>
                {copied ? "Copied!" : "Copy"}
              </Button>
            </div>
            <AlertDialogFooter>
              <AlertDialogAction onClick={onClose}>Done</AlertDialogAction>
            </AlertDialogFooter>
          </>
        ) : (
          <>
            <AlertDialogHeader>
              <AlertDialogTitle>Reset {name}'s password</AlertDialogTitle>
              <AlertDialogDescription>
                Set a temporary password. They'll choose their own at next
                sign-in.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <div className="flex flex-col gap-2">
              <Label htmlFor="reset-password-input">Temporary password</Label>
              <div className="flex items-center gap-2">
                <PasswordInput
                  id="reset-password-input"
                  value={password}
                  onChange={e => onPasswordChange(e.target.value)}
                  autoComplete="new-password"
                  placeholder="At least 8 characters"
                />
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => onPasswordChange(generatePassword())}
                >
                  Generate
                </Button>
              </div>
            </div>
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            <AlertDialogFooter>
              <AlertDialogCancel disabled={isSubmitting}>
                Cancel
              </AlertDialogCancel>
              <AlertDialogAction
                disabled={!passwordValid || isSubmitting}
                onClick={e => {
                  e.preventDefault();
                  onSubmit();
                }}
              >
                {isSubmitting ? "Setting…" : "Set temp password"}
              </AlertDialogAction>
            </AlertDialogFooter>
          </>
        )}
      </AlertDialogContent>
    </AlertDialog>
  );
}
