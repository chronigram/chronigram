import { useEffect, useState, type FormEvent } from "react";

import { useNavigate } from "react-router";

import { changePassword, signOut } from "@/frontend/api/auth";
import { useCompleteProfile } from "@/frontend/api/users/mutation/useCompleteProfile";
import { useUser } from "@/frontend/api/users/query/useUser";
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
import { Textarea } from "@/frontend/components/ui/textarea";
import { normalizeEmail } from "@/shared/users";

// Reachable while mustChangeCredentials is set
export function SetupPage() {
  const { data: user } = useUser();
  const navigate = useNavigate();
  const completeProfile = useCompleteProfile();

  const [name, setName] = useState(user?.name ?? "");
  const [email, setEmail] = useState(user?.email ?? "");
  const [username, setUsername] = useState(user?.username ?? "");
  const [bio, setBio] = useState(user?.bio ?? "");
  const [newPassword, setNewPassword] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    setName(user.name);
    setEmail(user.email);
    setUsername(user.username ?? "");
    setBio(user.bio ?? "");
  }, [user]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (newPassword && newPassword.length < 8) {
      setError("Password must be at least 8 characters");
      return;
    }

    try {
      await completeProfile.mutateAsync({
        name,
        email: normalizeEmail(email),
        username,
        bio
      });
      if (newPassword) {
        const cp = await changePassword({
          currentPassword: "", // bootstrap flow: not yet set by the user
          newPassword,
          revokeOtherSessions: false
        });
        if (cp.error) throw cp.error;
      }
      navigate("/", { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Setup failed");
    }
  }

  async function onSkip() {
    await signOut();
    navigate("/sign-in", { replace: true });
  }

  return (
    <Card className="w-full max-w-md">
      <CardHeader>
        <CardTitle>Set up your account</CardTitle>
        <CardDescription>
          Update your profile and choose a real password before continuing.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor="name">Name</Label>
            <Input
              id="name"
              value={name}
              onChange={e => setName(e.target.value)}
              required
              minLength={2}
              maxLength={100}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="email">Email</Label>
            <Input
              id="email"
              type="email"
              value={email}
              onChange={e => setEmail(e.target.value)}
              required
              autoComplete="email"
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="username">Username</Label>
            <Input
              id="username"
              value={username}
              onChange={e => setUsername(e.target.value.toLowerCase())}
              required
              minLength={3}
              maxLength={30}
              pattern="^[a-z][a-z0-9_]{2,29}$"
              placeholder="lowercase letters, digits, underscore"
              autoComplete="username"
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="bio">Bio (optional)</Label>
            <Textarea
              id="bio"
              value={bio}
              onChange={e => setBio(e.target.value)}
              maxLength={500}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="newPassword">New password</Label>
            <Input
              id="newPassword"
              type="password"
              value={newPassword}
              onChange={e => setNewPassword(e.target.value)}
              autoComplete="new-password"
              placeholder="At least 8 characters"
            />
          </div>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <div className="flex justify-between">
            <Button
              type="button"
              variant="ghost"
              onClick={onSkip}
              disabled={completeProfile.isPending}
            >
              Sign out instead
            </Button>
            <Button type="submit" disabled={completeProfile.isPending}>
              {completeProfile.isPending ? "Saving…" : "Save & continue"}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
