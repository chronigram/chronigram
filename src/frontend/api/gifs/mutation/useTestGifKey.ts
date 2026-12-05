import { useMutation } from "@tanstack/react-query";

import { api } from "@/frontend/api/eden";
import type { TestGifKeyBody } from "@/shared/gifs";

export function useTestGifKey() {
  return useMutation({
    mutationFn: async (body: TestGifKeyBody) => {
      const { data, error } = await api.gifs.settings.test.post(body);
      if (error) throw error;
      return data;
    }
  });
}
