import { Skeleton } from "@/frontend/components/ui/skeleton";

import { PostsGridSkeleton } from "./PostsGrid";

export function ProfileSkeleton() {
  return (
    <div className="flex w-full flex-col gap-8">
      <div className="mx-auto flex w-full max-w-[520px] flex-col items-center gap-3.5 pb-5">
        <Skeleton className="size-24 rounded-full" />
        <Skeleton className="h-7 w-40" />
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-8 w-28 rounded-full" />
      </div>
      <PostsGridSkeleton />
    </div>
  );
}
