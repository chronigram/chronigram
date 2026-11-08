import { Link, useParams } from "react-router";

import { useSession } from "@/frontend/api/auth";
import { useAuthorPosts } from "@/frontend/api/posts/query/useAuthorPosts";
import { useUserProfile } from "@/frontend/api/users/query/useUserProfile";
import { PageLayout } from "@/frontend/components/layout/PageLayout";
import { ClampableText } from "@/frontend/components/text/ClampableText";
import {
  Avatar,
  AvatarFallback,
  AvatarImage
} from "@/frontend/components/ui/avatar";
import { Button } from "@/frontend/components/ui/button";
import { formatMonthYear } from "@/frontend/lib/date";
import { mediaUrl } from "@/frontend/lib/media";
import { initials } from "@/frontend/lib/string";
import { isOwnProfile } from "@/frontend/lib/user";

import { PostsGrid } from "./components/PostsGrid";
import { ProfileSkeleton } from "./components/ProfileSkeleton";

export function ProfilePage() {
  const { username = "" } = useParams();
  const { data: session } = useSession();
  const { data: profile, isLoading, error } = useUserProfile(username);
  const posts = useAuthorPosts(username);

  const own = isOwnProfile(session?.user.id, profile?.id);
  const postCount = posts.data?.pages[0]?.total ?? 0;

  if (isLoading) {
    return (
      <PageLayout className="max-w-5xl">
        <ProfileSkeleton />
      </PageLayout>
    );
  }

  if (error || !profile) {
    return (
      <PageLayout className="max-w-5xl">
        <div className="flex w-full flex-col items-center gap-2 py-16 text-center">
          <p className="text-lg font-medium">User not found</p>
          <p className="text-sm text-muted-foreground">
            The account <span className="font-mono">@{username}</span>{" "}
            doesn&rsquo;t exist.
          </p>
          <Button asChild variant="link" className="mt-2">
            <Link to="/">Go home</Link>
          </Button>
        </div>
      </PageLayout>
    );
  }

  return (
    <PageLayout className="max-w-5xl">
      <div className="flex w-full flex-col gap-8">
        <section className="mx-auto flex w-full max-w-[520px] flex-col items-center gap-3.5 pb-5 text-center">
          <Avatar size="lg" className="size-24">
            {profile.avatar?.variants?.thumb && (
              <AvatarImage src={mediaUrl(profile.avatar.variants.thumb)} />
            )}
            <AvatarFallback className="text-2xl">
              {initials(profile.name)}
            </AvatarFallback>
          </Avatar>

          <div className="flex flex-col items-center gap-1">
            <h2 className="text-2xl font-bold tracking-tight">
              {profile.name}
            </h2>
            <p className="text-sm text-muted-foreground">@{profile.username}</p>
            <div className="flex flex-wrap items-center justify-center gap-2 mt-1">
              {own && (
                <Button asChild variant="secondary" size="sm">
                  <Link to="/settings/account/edit">Edit profile</Link>
                </Button>
              )}
              {postCount > 0 && (
                <Button asChild variant="outline" size="sm">
                  <Link to={`/immersive?user=${username}`}>Immersive mode</Link>
                </Button>
              )}
            </div>
          </div>

          {profile.bio && (
            <ClampableText
              text={profile.bio}
              lines={4}
              align="center"
              className="mt-2 max-w-[58ch]"
              textClassName="whitespace-pre-line break-words text-sm leading-relaxed text-center"
            />
          )}

          <div className="inline-flex items-center gap-[18px] rounded-full border border-border bg-transparent px-4 py-1.5 mt-2 text-sm text-muted-foreground">
            <span>
              <strong className="font-semibold text-foreground">
                {postCount}
              </strong>{" "}
              posts
            </span>
            <span className="size-[3px] rounded-full bg-current opacity-50" />
            <span>Joined {formatMonthYear(profile.createdAt)}</span>
          </div>
        </section>

        <PostsGrid username={username} own={own} />
      </div>
    </PageLayout>
  );
}
