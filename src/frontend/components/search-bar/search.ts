import { MIN_SEARCH_QUERY_LENGTH } from "./constants";

export function searchableQuery(
  query: string,
  minLength: number = MIN_SEARCH_QUERY_LENGTH
): string {
  const trimmed = query.trim();
  return trimmed.length >= minLength ? trimmed : "";
}
