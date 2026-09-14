import { useMutation, useQueryClient } from "@tanstack/react-query";

import { api } from "@/frontend/api/eden";
import { pendingInvitesOptions } from "@/frontend/api/invites/query/usePendingInvites";

export function useReissueInvite() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (userId: string) => {
      const { data, error } = await api
        .invites({ userId })
        .reissue.post(undefined);
      if (error) throw error;
      return data;
    },
    onSuccess: () =>
      qc.invalidateQueries({ queryKey: pendingInvitesOptions.queryKey })
  });
}
