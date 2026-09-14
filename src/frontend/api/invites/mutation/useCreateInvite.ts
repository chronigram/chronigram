import { useMutation, useQueryClient } from "@tanstack/react-query";

import { api } from "@/frontend/api/eden";
import { pendingInvitesOptions } from "@/frontend/api/invites/query/usePendingInvites";

export function useCreateInvite() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: {
      name: string;
      email: string;
      role?: "admin" | "user";
      password?: string;
    }) => {
      const { data, error } = await api.invites.post(body);
      if (error) throw error;
      return data;
    },
    onSuccess: () =>
      qc.invalidateQueries({ queryKey: pendingInvitesOptions.queryKey })
  });
}
