import { useMutation, useQueryClient } from "@tanstack/react-query";

import type { SystemCollectorKey } from "@/backend/modules/system/model";
import { api } from "@/frontend/api/eden";

import { systemInfoOptions } from "../query/useSystemInfo";

export function useRefreshSystem() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (collectors?: SystemCollectorKey[]) => {
      const { data, error } = await api.system.refresh.post(
        collectors ? { collectors } : undefined
      );
      if (error) throw error;
      return data;
    },
    onSuccess: data => {
      queryClient.setQueryData(systemInfoOptions.queryKey, data);
    }
  });
}
