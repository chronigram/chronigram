import { useState } from "react";

import { Link } from "react-router";

import { useSearch } from "@/frontend/api/search/query/useSearch";
import { PageLayout } from "@/frontend/components/layout/PageLayout";
import { SearchBar } from "@/frontend/components/search-bar/SearchBar";
import {
  Avatar,
  AvatarFallback,
  AvatarImage
} from "@/frontend/components/ui/avatar";
import { Button } from "@/frontend/components/ui/button";
import { Skeleton } from "@/frontend/components/ui/skeleton";
import { apiErrorMessage } from "@/frontend/lib/api-error";
import { mediaUrl } from "@/frontend/lib/media";
import { initials } from "@/frontend/lib/string";

export function SearchPage() {
  const [searchQ, setSearchQ] = useState("");
  const { data, isPending, isError, error, refetch } = useSearch(searchQ);

  const items = data?.items ?? [];

  return (
    <PageLayout
      header={
        <div className="flex min-h-14 items-center px-4">
          <SearchBar onChange={setSearchQ} placeholder="Search people…" />
        </div>
      }
      className="max-w-md"
    >
      {isPending ? (
        <SearchSkeleton />
      ) : isError ? (
        <div className="flex flex-col items-center gap-3 py-16 text-center">
          <p className="text-sm text-muted-foreground">
            {apiErrorMessage(error, "Couldn't load search results")}
          </p>
          <Button variant="secondary" size="sm" onClick={() => refetch()}>
            Try again
          </Button>
        </div>
      ) : items.length === 0 ? (
        <div className="flex flex-col items-center gap-2 py-16 text-center text-muted-foreground">
          <p className="text-sm">
            {searchQ ? `No people matching ‘${searchQ}’` : "No members found"}
          </p>
        </div>
      ) : (
        <section className="flex flex-col gap-3">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            People
          </h2>
          <div className="flex flex-col gap-1">
            {items.map(person => (
              <Link
                key={person.id}
                to={`/u/${person.username}`}
                className="flex items-center gap-3 py-2 transition-colors hover:opacity-80"
              >
                <Avatar size="lg">
                  {person.avatar?.variants?.thumb && (
                    <AvatarImage
                      src={mediaUrl(person.avatar.variants.thumb)}
                      alt={person.name}
                    />
                  )}
                  <AvatarFallback>{initials(person.name)}</AvatarFallback>
                </Avatar>
                <div className="min-w-0 flex-1 leading-tight">
                  <div className="flex items-baseline gap-2 truncate">
                    <span className="truncate text-sm font-medium">
                      {person.name}
                    </span>
                    {person.username && (
                      <span className="shrink-0 text-xs text-muted-foreground">
                        @{person.username}
                      </span>
                    )}
                  </div>
                  {person.bio && (
                    <p className="mt-0.5 truncate text-xs text-muted-foreground">
                      {person.bio}
                    </p>
                  )}
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}
    </PageLayout>
  );
}

function SearchSkeleton() {
  return (
    <div className="flex flex-col gap-4">
      <Skeleton className="h-4 w-16" />
      <div className="flex flex-col gap-3">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="flex items-center gap-3 py-1.5">
            <Skeleton className="size-10 rounded-full shrink-0" />
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
              <Skeleton className="h-4 w-28" />
              <Skeleton className="h-3 w-40" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
