import { queryOptions, useQuery } from "@tanstack/react-query";

import { api } from "@/frontend/api/eden";

export const membersOptions = queryOptions({
  queryKey: ["members"],
  queryFn: async () => {
    const { data, error } = await api.members.get();
    if (error) throw error;
    return data;
  }
});

export const useMembers = () => useQuery(membersOptions);
