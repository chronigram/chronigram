import { queryOptions, useQuery } from "@tanstack/react-query";

import { api } from "@/frontend/api/eden";

const SYSTEM_POLL_INTERVAL_MS = 5_000;

export const systemInfoOptions = queryOptions({
  queryKey: ["system"],
  queryFn: async () => {
    const { data, error } = await api.system.get();
    if (error) throw error;
    return data;
  }
});

export function useSystemInfo() {
  return useQuery({
    ...systemInfoOptions,
    refetchInterval: SYSTEM_POLL_INTERVAL_MS,
    refetchIntervalInBackground: false
  });
}
