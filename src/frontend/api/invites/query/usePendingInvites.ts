import { queryOptions, useQuery } from "@tanstack/react-query";

import { api } from "@/frontend/api/eden";

export const pendingInvitesOptions = queryOptions({
  queryKey: ["invites"],
  queryFn: async () => {
    const { data, error } = await api.invites.get();
    if (error) throw error;
    return data;
  }
});

export const usePendingInvites = () => useQuery(pendingInvitesOptions);
