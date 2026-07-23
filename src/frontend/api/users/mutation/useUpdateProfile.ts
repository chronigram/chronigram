import { useMutation, useQueryClient } from "@tanstack/react-query";

import { api } from "../../api";
import { userOptions } from "../query/useUser";
import type { UpdateProfileBody } from "../types";

export function useUpdateProfile() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: UpdateProfileBody) => {
      const { data, error } = await api.users.patch(body);
      if (error) throw error;
      return data;
    },
    onSuccess: data => {
      qc.invalidateQueries({ queryKey: userOptions.queryKey });
      // Invalidate any cached profile for the (possibly new) handle.
      qc.invalidateQueries({ queryKey: ["user", "profile"] });
      if (data.username) {
        qc.setQueryData(["user", "profile", data.username], data);
      }
    }
  });
}
