import { queryOptions, useQuery } from "@tanstack/react-query";

import { api } from "@/frontend/api/eden";

const systemAboutOptions = queryOptions({
  queryKey: ["system", "about"],
  queryFn: async () => {
    const { data, error } = await api.system.about.get();
    if (error) throw error;
    return data;
  }
});

export function useSystemAbout() {
  return useQuery({
    ...systemAboutOptions,
    staleTime: 5 * 60_000
  });
}
