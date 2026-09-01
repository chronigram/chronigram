import { queryOptions, useQuery } from "@tanstack/react-query";

import { api } from "@/frontend/api/eden";

export const userOptions = queryOptions({
  queryKey: ["user"],
  queryFn: async () => {
    const { data, error } = await api.users.get();
    if (error) throw error;
    return data;
  }
});

export const useUser = () => useQuery(userOptions);
