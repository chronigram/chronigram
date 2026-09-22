import {
  keepPreviousData,
  queryOptions,
  useQuery
} from "@tanstack/react-query";

import { api } from "@/frontend/api/eden";

export function searchOptions(q: string) {
  return queryOptions({
    queryKey: ["search", q],
    staleTime: 30_000,
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const { data, error } = await api.search.get({
        query: q ? { q } : {}
      });
      if (error) throw error;
      return data;
    }
  });
}

export function useSearch(q: string) {
  return useQuery(searchOptions(q));
}
