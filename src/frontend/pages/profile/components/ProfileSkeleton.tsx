import { Skeleton } from "@/frontend/components/ui/skeleton";

import { PostsGridSkeleton } from "./PostsGrid";

export function ProfileSkeleton() {
  return (
    <div className="flex w-full flex-col gap-8">
      <div className="flex flex-col gap-6 sm:flex-row sm:items-center">
        <Skeleton className="size-24 rounded-full" />
        <div className="flex flex-1 flex-col gap-3">
          <Skeleton className="h-6 w-40" />
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-4 w-64" />
        </div>
      </div>
      <PostsGridSkeleton />
    </div>
  );
}
