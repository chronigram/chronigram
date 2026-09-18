import { useMutation, useQueryClient } from "@tanstack/react-query";

import { api } from "@/frontend/api/eden";
import { membersOptions } from "@/frontend/api/members/query/useMembers";
import { userOptions } from "@/frontend/api/users/query/useUser";

export function useUpdateMember() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { userId: string; role: "admin" | "user" }) => {
      const { data, error } = await api
        .members({ userId: input.userId })
        .patch({ role: input.role });
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: membersOptions.queryKey });
      qc.invalidateQueries({ queryKey: userOptions.queryKey });
    }
  });
}
