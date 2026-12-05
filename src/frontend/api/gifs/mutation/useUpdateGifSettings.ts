import { useMutation, useQueryClient } from "@tanstack/react-query";

import { api } from "@/frontend/api/eden";
import { adminGifSettingsOptions } from "@/frontend/api/gifs/query/useAdminGifSettings";
import { gifConfigOptions } from "@/frontend/api/gifs/query/useGifConfig";
import type { UpdateGifSettingsBody } from "@/shared/gifs";

export function useUpdateGifSettings() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (body: UpdateGifSettingsBody) => {
      const { data, error } = await api.gifs.settings.patch(body);
      if (error) throw error;
      return data;
    },
    onSuccess: data => {
      queryClient.setQueryData(adminGifSettingsOptions.queryKey, data);
      queryClient.invalidateQueries({ queryKey: gifConfigOptions.queryKey });
      queryClient.invalidateQueries({ queryKey: ["gifs", "feed"] });
    }
  });
}
