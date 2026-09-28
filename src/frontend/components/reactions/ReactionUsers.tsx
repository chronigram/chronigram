import { useState } from "react";

import { useMediaQuery } from "@uidotdev/usehooks";
import { Users } from "lucide-react";
import { Link } from "react-router";

import type { TargetType } from "@/backend/modules/reactions/model";
import { useReactionGroups } from "@/frontend/api/reactions/query/useReactionGroups";
import { useUser } from "@/frontend/api/users/query/useUser";
import {
  Avatar,
  AvatarFallback,
  AvatarImage
} from "@/frontend/components/ui/avatar";
import { Button } from "@/frontend/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger
} from "@/frontend/components/ui/dialog";
import {
  Popover,
  PopoverContent,
  PopoverTrigger
} from "@/frontend/components/ui/popover";
import { Skeleton } from "@/frontend/components/ui/skeleton";
import { mediaUrl } from "@/frontend/lib/media";
import { initials } from "@/frontend/lib/string";
import { isOwnProfile } from "@/frontend/lib/user";

function ReactionUsersContent({
  targetType,
  targetId
}: {
  targetType: TargetType;
  targetId: string;
}) {
  const { data, isPending, isError } = useReactionGroups(targetType, targetId);
  const { data: me } = useUser();

  if (isPending) {
    return (
      <div className="flex flex-col gap-3 py-2">
        <Skeleton className="h-4 w-20" />
        <div className="flex items-center gap-2">
          <Skeleton className="size-7 rounded-full" />
          <Skeleton className="h-3.5 w-24" />
        </div>
      </div>
    );
  }

  if (isError || !data) {
    return (
      <div className="py-4 text-center text-xs text-muted-foreground">
        Couldn’t load reactions
      </div>
    );
  }

  if (data.groups.length === 0) {
    return (
      <div className="py-4 text-center text-xs text-muted-foreground">
        No reactions yet
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {data.groups.map(group => (
        <div key={group.emoji} className="flex flex-col gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
            <span className="text-sm">{group.emoji}</span>
            <span>{group.count}</span>
          </div>
          <div className="flex flex-col gap-1">
            {group.users.map(u => {
              const isOwn = isOwnProfile(me?.id, u.id);
              return (
                <div
                  key={u.id}
                  className="flex items-center gap-2 rounded-md px-2 py-1 text-xs"
                >
                  <Avatar size="sm" className="size-6">
                    {u.avatar?.variants?.thumb && (
                      <AvatarImage
                        src={mediaUrl(u.avatar.variants.thumb)}
                        alt={u.name}
                      />
                    )}
                    <AvatarFallback className="text-[10px]">
                      {initials(u.name)}
                    </AvatarFallback>
                  </Avatar>
                  <div className="flex min-w-0 flex-1 items-center gap-1">
                    {u.username ? (
                      <Link
                        to={`/u/${u.username}`}
                        className="truncate hover:underline"
                      >
                        {u.username}
                      </Link>
                    ) : (
                      <span className="truncate">{u.name}</span>
                    )}
                    {isOwn && (
                      <span className="shrink-0 text-[10px] text-muted-foreground">
                        (you)
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

export function ReactionUsers({
  targetType,
  targetId,
  totalCount
}: {
  targetType: TargetType;
  targetId: string;
  totalCount: number;
}) {
  const isDesktop = useMediaQuery("(min-width: 640px)");
  const [open, setOpen] = useState(false);

  if (totalCount <= 0) return null;

  const triggerButton = (
    <Button
      variant="ghost"
      size="sm"
      className="h-7 gap-1 px-2 text-xs text-muted-foreground hover:text-foreground"
      aria-label={`${totalCount} reaction${totalCount === 1 ? "" : "s"}, view who reacted`}
    >
      <Users className="size-3.5" />
      <span>{totalCount}</span>
    </Button>
  );

  if (isDesktop) {
    return (
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>{triggerButton}</PopoverTrigger>
        <PopoverContent
          align="start"
          side="top"
          className="max-h-[min(20rem,60dvh)] w-72 overflow-y-auto p-3 scrollbar-none [&::-webkit-scrollbar]:hidden"
        >
          <div className="mb-2 text-xs font-semibold text-muted-foreground">
            Reactions
          </div>
          <ReactionUsersContent targetType={targetType} targetId={targetId} />
        </PopoverContent>
      </Popover>
    );
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{triggerButton}</DialogTrigger>
      <DialogContent className="flex h-dvh w-full max-w-none flex-col gap-0 rounded-none p-0">
        <DialogHeader className="border-b px-4 py-3">
          <DialogTitle className="text-base font-semibold">
            Reactions
          </DialogTitle>
        </DialogHeader>
        <div className="flex-1 overflow-y-auto p-4 scrollbar-none [&::-webkit-scrollbar]:hidden">
          <ReactionUsersContent targetType={targetType} targetId={targetId} />
        </div>
      </DialogContent>
    </Dialog>
  );
}
