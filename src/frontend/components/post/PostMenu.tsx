import { MoreVertical, Share, Trash2 } from "lucide-react";

import { Button } from "@/frontend/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuShortcut,
  DropdownMenuTrigger
} from "@/frontend/components/ui/dropdown-menu";
import { copyToClipboard } from "@/frontend/lib/clipboard";

import { DeletePostDialog } from "./DeletePostDialog";
import { usePostDeletion } from "./usePostDeletion";

export type PostMenuTarget = {
  id: string;
  author: {
    id: string;
  };
};

export type PostMenuProps = {
  post: PostMenuTarget;
  onDeleted?: () => void;
};

export function PostMenu({ post, onDeleted }: PostMenuProps) {
  const {
    canDelete,
    confirmOpen,
    deleteError,
    isDeleting,
    requestDelete,
    confirmDelete,
    dismissDelete
  } = usePostDeletion(post, onDeleted);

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
          {canDelete && (
            <DropdownMenuItem variant="destructive" onSelect={requestDelete}>
              Delete
              <DropdownMenuShortcut>
                <Trash2 aria-hidden="true" />
              </DropdownMenuShortcut>
            </DropdownMenuItem>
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
    </>
  );
}
