import { useNavigate } from "react-router";

import { useUpdateProfile } from "@/frontend/api/users/mutation/useUpdateProfile";
import { useUser } from "@/frontend/api/users/query/useUser";
import { PageHeader } from "@/frontend/components/layout/PageHeader";
import { PageLayout } from "@/frontend/components/layout/PageLayout";
import type { UpdateProfileBody } from "@/shared/users";

import { ProfileForm } from "./components/ProfileForm";

export function EditProfilePage() {
  const navigate = useNavigate();
  const { data: user, isLoading } = useUser();
  const updateProfile = useUpdateProfile();

  async function onSubmit(body: UpdateProfileBody) {
    const updated = await updateProfile.mutateAsync(body);
    navigate(`/u/${updated.username}`, { replace: true });
  }

  if (isLoading || !user) return null;

  return (
    <PageLayout
      header={
        <PageHeader
          title="Edit profile"
          showBackButton
          backFallback={user.username ? `/u/${user.username}` : "/"}
        />
      }
    >
      <ProfileForm
        key={user.id}
        user={user}
        submitting={updateProfile.isPending}
        onSubmit={onSubmit}
        onCancel={() =>
          navigate(user.username ? `/u/${user.username}` : "/", {
            replace: true
          })
        }
      />
    </PageLayout>
  );
}
