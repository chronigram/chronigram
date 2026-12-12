import { MoreVertical, Share, Trash2, UserRound } from "lucide-react";

import type { MediaView } from "@/backend/modules/media/model";
import { useUpdatePostLetterbox } from "@/frontend/api/posts/mutation/useUpdatePostLetterbox";
import { CropOverlay } from "@/frontend/components/crop/CropOverlay";
import { LETTERBOX_LABELS } from "@/frontend/components/media/letterbox";
import { Button } from "@/frontend/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger
} from "@/frontend/components/ui/dropdown-menu";
import { copyToClipboard } from "@/frontend/lib/clipboard";
import { mediaUrl } from "@/frontend/lib/media";
import {
  LETTERBOX_STYLES,
  letterboxStyleSchema,
  type LetterboxStyle
} from "@/shared/media";

import { AvatarMediaPickerDialog } from "./AvatarMediaPickerDialog";
import { DeletePostDialog } from "./DeletePostDialog";
import { usePostAvatar } from "./usePostAvatar";
import { usePostDeletion } from "./usePostDeletion";

type PostMenuTarget = {
  id: string;
  author: {
    id: string;
  };
  letterboxStyle: LetterboxStyle;
  media: MediaView[];
};

type PostMenuProps = {
  post: PostMenuTarget;
  onDeleted?: () => void;
};

export function PostMenu({ post, onDeleted }: PostMenuProps) {
  const {
    canEdit,
    confirmOpen,
    deleteError,
    isDeleting,
    requestDelete,
    confirmDelete,
    dismissDelete
  } = usePostDeletion(post, onDeleted);
  const {
    pickerOpen,
    croppingMedia,
    requestAvatar,
    handleSelectMedia,
    dismissPicker,
    handleApply,
    dismissCrop
  } = usePostAvatar(post.media);
  const updateLetterbox = useUpdatePostLetterbox();
  const hasImages = post.media.some(item => item.kind !== "video");

  async function handleShare() {
    const url = `${window.location.origin}/p/${post.id}`;
    if (navigator.share) {
      try {
        await navigator.share({ url });
        return;
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") {
          return;
        }
      }
    }

    await copyToClipboard(url);
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Post actions"
          >
            <MoreVertical aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={handleShare}>
            Share
            <DropdownMenuShortcut>
              <Share aria-hidden="true" />
            </DropdownMenuShortcut>
          </DropdownMenuItem>
          {hasImages && (
            <DropdownMenuItem onSelect={requestAvatar}>
              Use as profile photo
              <DropdownMenuShortcut>
                <UserRound aria-hidden="true" />
              </DropdownMenuShortcut>
            </DropdownMenuItem>
          )}
          {canEdit && (
            <>
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>Letterbox</DropdownMenuSubTrigger>
                <DropdownMenuSubContent>
                  <DropdownMenuRadioGroup
                    value={post.letterboxStyle}
                    onValueChange={value => {
                      const parsed = letterboxStyleSchema.safeParse(value);
                      if (parsed.success) {
                        updateLetterbox.mutate({
                          postId: post.id,
                          letterboxStyle: parsed.data
                        });
                      }
                    }}
                  >
                    {LETTERBOX_STYLES.map(style => (
                      <DropdownMenuRadioItem
                        key={style}
                        value={style}
                        disabled={updateLetterbox.isPending}
                      >
                        {LETTERBOX_LABELS[style]}
                      </DropdownMenuRadioItem>
                    ))}
                  </DropdownMenuRadioGroup>
                </DropdownMenuSubContent>
              </DropdownMenuSub>
              <DropdownMenuItem variant="destructive" onSelect={requestDelete}>
                Delete
                <DropdownMenuShortcut>
                  <Trash2 aria-hidden="true" />
                </DropdownMenuShortcut>
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      <DeletePostDialog
        open={confirmOpen}
        onDismiss={dismissDelete}
        onConfirm={confirmDelete}
        isDeleting={isDeleting}
        error={deleteError}
      />

      <AvatarMediaPickerDialog
        open={pickerOpen}
        media={post.media}
        onSelect={handleSelectMedia}
        onDismiss={dismissPicker}
      />

      {croppingMedia && (
        <CropOverlay
          key={croppingMedia.id}
          source={{
            kind: "url",
            url: mediaUrl(croppingMedia.path),
            name: croppingMedia.path.split("/").pop() || "photo"
          }}
          lockAspect={1}
          cropShape="round"
          headerLabel="Profile photo"
          applyLabel="Save"
          onApply={handleApply}
          onCancel={dismissCrop}
        />
      )}
    </>
  );
}
