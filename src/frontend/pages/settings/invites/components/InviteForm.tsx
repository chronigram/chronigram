import type { FormEvent } from "react";

import {
  SegmentedControl,
  SegmentedControlItem
} from "@/frontend/components/segmented-control/SegmentedControl";
import { Button } from "@/frontend/components/ui/button";
import { Card, CardContent } from "@/frontend/components/ui/card";
import { Input } from "@/frontend/components/ui/input";
import { Label } from "@/frontend/components/ui/label";
import { PasswordInput } from "@/frontend/components/ui/password-input";
import { PASSWORD_MIN_LENGTH } from "@/shared/users";

export type InviteFormState = {
  name: string;
  email: string;
  role: "user" | "admin";
  password: string;
};

type InviteFormProps = {
  form: InviteFormState;
  onChange: (patch: Partial<InviteFormState>) => void;
  onSubmit: (e: FormEvent<HTMLFormElement>) => void;
  busy: boolean;
  error: string | null;
};

export function InviteForm({
  form,
  onChange,
  onSubmit,
  busy,
  error
}: InviteFormProps) {
  return (
    <Card className="w-full @container">
      <CardContent>
        <form onSubmit={onSubmit} className="flex flex-col gap-4">
          <div className="flex flex-col gap-[7px]">
            <Label htmlFor="invite-name" className="text-[13px] font-medium">
              Name
            </Label>
            <Input
              id="invite-name"
              variant="soft"
              value={form.name}
              onChange={e => onChange({ name: e.target.value })}
              placeholder="Yasmin"
              required
              minLength={2}
              maxLength={100}
            />
          </div>

          <div className="flex flex-col gap-[7px]">
            <Label htmlFor="invite-email" className="text-[13px] font-medium">
              Email
            </Label>
            <Input
              id="invite-email"
              type="email"
              variant="soft"
              value={form.email}
              onChange={e => onChange({ email: e.target.value })}
              placeholder="yasmin@chronigram"
              required
              autoComplete="off"
            />
          </div>

          <div className="flex flex-col gap-[7px]">
            <span className="text-[13px] font-medium">Role</span>
            <SegmentedControl
              value={form.role}
              onValueChange={role =>
                onChange({ role: role as InviteFormState["role"] })
              }
              aria-label="Role"
            >
              <SegmentedControlItem value="user" className="px-3.5!">
                Member
              </SegmentedControlItem>
              <SegmentedControlItem value="admin" className="px-3.5!">
                Admin
              </SegmentedControlItem>
            </SegmentedControl>
          </div>

          <div className="flex flex-col gap-[7px]">
            <Label
              htmlFor="invite-password"
              className="text-[13px] font-medium"
            >
              Temporary password
            </Label>
            <PasswordInput
              id="invite-password"
              variant="soft"
              value={form.password}
              onChange={e => onChange({ password: e.target.value })}
              autoComplete="new-password"
              minLength={PASSWORD_MIN_LENGTH}
            />
            <p className="text-xs text-muted-foreground">
              Optional. Leave blank to share an invite link.
            </p>
          </div>

          {error && (
            <p role="alert" className="mt-3.5 text-[13px] text-destructive">
              {error}
            </p>
          )}

          <div className="mt-5 flex justify-end">
            <Button type="submit" disabled={busy}>
              {busy ? "Inviting…" : "Invite"}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
