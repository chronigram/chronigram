import { useMutation, useQueryClient } from "@tanstack/react-query";

import { api } from "@/frontend/api/eden";
import { membersOptions } from "@/frontend/api/members/query/useMembers";

export function useResetMemberPassword() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { userId: string; password: string }) => {
      const { data, error } = await api
        .members({ userId: input.userId })
        ["reset-password"].post({ password: input.password });
      if (error) throw error;
      return data;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: membersOptions.queryKey })
  });
}
