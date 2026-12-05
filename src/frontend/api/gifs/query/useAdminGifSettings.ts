import { queryOptions, useQuery } from "@tanstack/react-query";

import { api } from "@/frontend/api/eden";

export const adminGifSettingsOptions = queryOptions({
  queryKey: ["gifs", "admin-settings"],
  queryFn: async () => {
    const { data, error } = await api.gifs.settings.get();
    if (error) throw error;
    return data;
  }
});

export function useAdminGifSettings(options?: { enabled?: boolean }) {
  return useQuery({
    ...adminGifSettingsOptions,
    enabled: options?.enabled
  });
}
