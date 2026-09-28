import { useMutation, useQueryClient } from "@tanstack/react-query";

import type {
  ReactionMutationResult,
  TargetType
} from "@/backend/modules/reactions/model";
import { api } from "@/frontend/api/eden";
import { reactionGroupsKey } from "@/frontend/api/reactions/query/useReactionGroups";
import type { ReactionEmoji } from "@/shared/reactions";

import { applyReactionChange } from "./applyReactionChange";

interface ToggleReactionInput {
  targetType: TargetType;
  targetId: string;
  emoji: ReactionEmoji;
  on: boolean;
}

export function useToggleReaction() {
  const qc = useQueryClient();

  return useMutation<ReactionMutationResult, unknown, ToggleReactionInput>({
    mutationFn: async ({ targetType, targetId, emoji, on }) => {
      if (on) {
        const { data, error } = await api.reactions.post({
          targetType,
          targetId,
          emoji
        });
        if (error) throw error;
        return data;
      }
      const { data, error } = await api.reactions.delete(
        {},
        {
          query: { targetType, targetId, emoji }
        }
      );
      if (error) throw error;
      return data;
    },
    onSuccess: data => {
      applyReactionChange(qc, data);
    },
    onError: (_err, variables) => {
      qc.invalidateQueries({
        queryKey: [variables.targetType === "post" ? "posts" : "comments"]
      });
      qc.invalidateQueries({
        queryKey: reactionGroupsKey(variables.targetType, variables.targetId)
      });
    }
  });
}
