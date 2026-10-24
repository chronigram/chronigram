import { useMemo } from "react";

import { queryOptions, useQuery } from "@tanstack/react-query";

import { api } from "@/frontend/api/eden";
import { DEFAULT_DECODABLE_IMAGE_TYPES } from "@/shared/media";

export const mediaCapabilitiesOptions = queryOptions({
  queryKey: ["media-capabilities"],
  staleTime: Infinity,
  gcTime: Infinity,
  queryFn: async () => {
    const { data, error } = await api.media.capabilities.get();
    if (error) throw error;
    return data;
  }
});

const DEFAULT_DECODABLE_SET: ReadonlySet<string> = new Set(
  DEFAULT_DECODABLE_IMAGE_TYPES
);

export function useMediaCapabilities(): ReadonlySet<string> {
  const { data } = useQuery(mediaCapabilitiesOptions);
  return useMemo(
    () =>
      data?.decodableImageTypes
        ? new Set(data.decodableImageTypes)
        : DEFAULT_DECODABLE_SET,
    [data]
  );
}
