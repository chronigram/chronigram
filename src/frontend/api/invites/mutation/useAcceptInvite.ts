import { useMutation } from "@tanstack/react-query";

import { api } from "@/frontend/api/eden";

export function useAcceptInvite() {
  return useMutation({
    mutationFn: async (body: { token: string; newPassword: string }) => {
      const { data, error } = await api.invites.accept.post(body);
      if (error) throw error;
      return data;
    }
  });
}
