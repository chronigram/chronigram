import { useMutation, useQueryClient } from "@tanstack/react-query";

import { api } from "@/frontend/api/eden";
import type { SetupProfileBody } from "@/shared/users";

import { userOptions } from "../query/useUser";

export function useCompleteProfile() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: SetupProfileBody) => {
      const { data, error } = await api.users.setup.post(body);
      if (error) throw error;
      return data;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: userOptions.queryKey })
  });
}
