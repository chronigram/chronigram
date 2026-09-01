import { useMutation, useQueryClient } from "@tanstack/react-query";

import { api } from "@/frontend/api/eden";
import type { UpdateProfileBody } from "@/shared/users";

import { userOptions } from "../query/useUser";

export function useUpdateProfile() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: UpdateProfileBody) => {
      const { data, error } = await api.users.patch(body);
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: userOptions.queryKey });
      qc.invalidateQueries({ queryKey: ["user", "profile"] });
    }
  });
}
