import { useMutation, useQueryClient } from "@tanstack/react-query";

import { api } from "@/frontend/api/eden";
import { useUser, userOptions } from "@/frontend/api/users/query/useUser";
import { apiErrorMessage } from "@/frontend/lib/api-error";

export function useSetAvatar() {
  const qc = useQueryClient();
  const { data: me } = useUser();

  return useMutation({
    mutationFn: async (file: File) => {
      if (!me?.id) {
        throw new Error("You must be logged in to set a profile photo");
      }

      try {
        const { data: media, error: uploadError } = await api.media.post({
          file,
          expectedUploaderId: me.id
        });
        if (uploadError) throw uploadError;

        const { data: user, error: patchError } = await api.users.patch({
          avatarMediaId: media.id
        });
        if (patchError) throw patchError;

        return user;
      } catch (err) {
        throw new Error(apiErrorMessage(err, "Failed to set profile photo"));
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: userOptions.queryKey });
      qc.invalidateQueries({ queryKey: ["user", "profile"] });
      qc.invalidateQueries({ queryKey: ["posts"] });
      qc.invalidateQueries({ queryKey: ["comments"] });
      qc.invalidateQueries({ queryKey: ["search"] });
      qc.invalidateQueries({ queryKey: ["reactions"] });
    }
  });
}
