import { useQuery } from "@tanstack/react-query";

import type { TargetType } from "@/backend/modules/reactions/model";
import { api } from "@/frontend/api/eden";

export function reactionGroupsKey(targetType: TargetType, targetId: string) {
  return ["reactions", "groups", targetType, targetId] as const;
}

export function useReactionGroups(targetType: TargetType, targetId: string) {
  return useQuery({
    queryKey: reactionGroupsKey(targetType, targetId),
    queryFn: async () => {
      const { data, error } = await api.reactions.get({
        query: { targetType, targetId }
      });
      if (error) throw error;
      return data;
    }
  });
}
