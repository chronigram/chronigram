import { queryOptions, useQuery } from "@tanstack/react-query";

import { api } from "@/frontend/api/eden";

export const inviteVerificationOptions = (token: string) =>
  queryOptions({
    queryKey: ["invite", "verify", token],
    queryFn: async () => {
      const { data, error } = await api.invites.verify.get({
        query: { token }
      });
      if (error) throw error;
      return data;
    }
  });

export const useInviteVerification = (token: string | null) =>
  useQuery({
    ...inviteVerificationOptions(token ?? ""),
    enabled: Boolean(token)
  });
