import { useState } from "react";

import {
  ChevronRight,
  Clapperboard,
  Info,
  Server,
  UserPlus,
  Users
} from "lucide-react";
import { Link } from "react-router";

import { useAdminGifSettings } from "@/frontend/api/gifs/query/useAdminGifSettings";
import { usePendingInvites } from "@/frontend/api/invites/query/usePendingInvites";
import { useMembers } from "@/frontend/api/members/query/useMembers";
import { useSystemAbout } from "@/frontend/api/system/query/useSystemAbout";
import { Badge } from "@/frontend/components/ui/badge";
import { Card } from "@/frontend/components/ui/card";
import type { GifSearchProvider } from "@/shared/gifs";

import { AboutDialog } from "./AboutDialog";

const GIF_PROVIDER_LABELS: Record<GifSearchProvider, string> = {
  klipy: "Klipy",
  giphy: "Giphy"
};

export function CommunityCard() {
  const members = useMembers();
  const pending = usePendingInvites();
  const gifSettings = useAdminGifSettings();
  const about = useSystemAbout();
  const [aboutOpen, setAboutOpen] = useState(false);

  const membersTotal = members.data?.total;
  const invitesTotal = pending.data?.total;
  const gifData = gifSettings.data;
  const gifProviderHasKey = gifData
    ? gifData.provider === "klipy"
      ? gifData.hasKlipyApiKey
      : gifData.hasGiphyApiKey
    : false;
  const gifStatus = gifData
    ? gifData.enabled && gifProviderHasKey
      ? GIF_PROVIDER_LABELS[gifData.provider]
      : "Off"
    : null;

  return (
    <>
      <Card className="gap-0! py-0! overflow-hidden divide-y divide-border">
        <Link
          to="admin/members"
          className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/45"
        >
          <Users aria-hidden="true" className="size-5 shrink-0 text-primary" />
          <span className="flex-1 min-w-0 text-sm font-medium">Members</span>
          {typeof membersTotal === "number" && (
            <span className="text-xs text-muted-foreground whitespace-nowrap">
              {membersTotal} members
            </span>
          )}
          <ChevronRight
            aria-hidden="true"
            className="size-4 shrink-0 text-muted-foreground/70"
          />
        </Link>
        <Link
          to="admin/invites"
          className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/45"
        >
          <UserPlus
            aria-hidden="true"
            className="size-5 shrink-0 text-primary"
          />
          <span className="flex-1 min-w-0 text-sm font-medium">Invites</span>
          {typeof invitesTotal === "number" && (
            <span className="text-xs text-muted-foreground whitespace-nowrap">
              {invitesTotal} pending
            </span>
          )}
          <ChevronRight
            aria-hidden="true"
            className="size-4 shrink-0 text-muted-foreground/70"
          />
        </Link>
        <Link
          to="admin/gifs"
          className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/45"
        >
          <Clapperboard
            aria-hidden="true"
            className="size-5 shrink-0 text-primary"
          />
          <span className="flex-1 min-w-0 text-sm font-medium">GIF picker</span>
          {gifStatus && (
            <span className="text-xs text-muted-foreground whitespace-nowrap">
              {gifStatus}
            </span>
          )}
          <ChevronRight
            aria-hidden="true"
            className="size-4 shrink-0 text-muted-foreground/70"
          />
        </Link>
        <Link
          to="admin/system"
          className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/45"
        >
          <Server aria-hidden="true" className="size-5 shrink-0 text-primary" />
          <span className="flex-1 min-w-0 text-sm font-medium">System</span>
          <ChevronRight
            aria-hidden="true"
            className="size-4 shrink-0 text-muted-foreground/70"
          />
        </Link>
        <button
          type="button"
          onClick={() => {
            setAboutOpen(true);
            if (about.isError) void about.refetch();
          }}
          className="flex w-full cursor-pointer items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/45"
        >
          <Info aria-hidden="true" className="size-5 shrink-0 text-primary" />
          <span className="flex-1 min-w-0 text-sm font-medium">About</span>
          {about.data?.update.status === "available" && (
            <Badge className="rounded-full! px-2.5!">New version</Badge>
          )}
          <ChevronRight
            aria-hidden="true"
            className="size-4 shrink-0 text-muted-foreground/70"
          />
        </button>
      </Card>
      <AboutDialog
        open={aboutOpen}
        onOpenChange={setAboutOpen}
        about={about.data}
        isError={about.isError}
      />
    </>
  );
}
