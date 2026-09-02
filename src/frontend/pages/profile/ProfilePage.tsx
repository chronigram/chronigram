import { Link, useParams } from "react-router";

import { useSession } from "@/frontend/api/auth";
import { useAuthorPosts } from "@/frontend/api/posts/query/useAuthorPosts";
import { useUserProfile } from "@/frontend/api/users/query/useUserProfile";
import { PageLayout } from "@/frontend/components/layout/PageLayout";
import {
  Avatar,
  AvatarFallback,
  AvatarImage
} from "@/frontend/components/ui/avatar";
import { Button } from "@/frontend/components/ui/button";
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
      <PageLayout>
        <ProfileSkeleton />
      </PageLayout>
    );
  }

  if (error || !profile) {
    return (
      <PageLayout>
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
    <PageLayout>
      <div className="flex w-full flex-col gap-8">
        <section className="flex flex-col gap-6 sm:flex-row sm:items-center">
          <Avatar size="lg" className="size-20 sm:size-24">
            {profile.avatar?.variants?.thumb && (
              <AvatarImage src={mediaUrl(profile.avatar.variants.thumb)} />
            )}
            <AvatarFallback className="text-2xl">
              {initials(profile.name)}
            </AvatarFallback>
          </Avatar>

          <div className="flex flex-1 flex-col gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="text-xl font-semibold">{profile.name}</h2>
              {own && (
                <Button asChild variant="secondary" size="sm">
                  <Link to="/accounts/edit">Edit profile</Link>
                </Button>
              )}
            </div>
            <p className="text-sm text-muted-foreground">@{profile.username}</p>

            {/* Followers/following stay placeholders until the follows epic. */}
            <div className="flex gap-6 text-sm">
              <span>
                <strong>{postCount}</strong>{" "}
                <span className="text-muted-foreground">posts</span>
              </span>
              <span>
                <strong>0</strong>{" "}
                <span className="text-muted-foreground">followers</span>
              </span>
              <span>
                <strong>0</strong>{" "}
                <span className="text-muted-foreground">following</span>
              </span>
            </div>
          </div>
        </section>

        {profile.bio && (
          <p className="max-w-prose whitespace-pre-line text-sm">
            {profile.bio}
          </p>
        )}

        <PostsGrid username={username} own={own} />
      </div>
    </PageLayout>
  );
}
