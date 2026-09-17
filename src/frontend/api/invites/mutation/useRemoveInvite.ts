import { useMutation, useQueryClient } from "@tanstack/react-query";

import { api } from "@/frontend/api/eden";
import { pendingInvitesOptions } from "@/frontend/api/invites/query/usePendingInvites";

export function useRemoveInvite() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (userId: string) => {
      const { data, error } = await api.invites({ userId }).delete();
      if (error) throw error;
      return data;
    },
    onSuccess: () =>
      qc.invalidateQueries({ queryKey: pendingInvitesOptions.queryKey })
  });
}
