import { queryOptions, useQuery } from "@tanstack/react-query";

import { api } from "@/frontend/api/eden";

export function userProfileOptions(username: string) {
  return queryOptions({
    queryKey: ["user", "profile", username],
    queryFn: async () => {
      const { data, error } = await api.users({ username }).get();
      if (error) throw error;
      return data;
    }
  });
}

export function useUserProfile(username: string) {
  return useQuery(userProfileOptions(username));
}
