import type { MediaView } from "@/backend/modules/media/model";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from "@/frontend/components/ui/dialog";
import { mediaUrl } from "@/frontend/lib/media";

type AvatarMediaPickerDialogProps = {
  open: boolean;
  media: MediaView[];
  onSelect: (media: MediaView) => void;
  onDismiss: () => void;
};

export function AvatarMediaPickerDialog({
  open,
  media,
  onSelect,
  onDismiss
}: AvatarMediaPickerDialogProps) {
  const imageMedia = media.filter(item => item.kind !== "video");

  return (
    <Dialog
      open={open}
      onOpenChange={nextOpen => {
        if (!nextOpen) {
          onDismiss();
        }
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Choose photo</DialogTitle>
          <DialogDescription>
            Pick an image from this post to use as your profile photo
          </DialogDescription>
        </DialogHeader>
        <div className="grid max-h-[60vh] grid-cols-3 gap-2 overflow-y-auto p-0.5">
          {imageMedia.map((item, index) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelect(item)}
              aria-label={`Use image ${index + 1}`}
              className="relative aspect-square overflow-hidden rounded-md border-2 border-transparent transition-colors hover:border-ring focus-visible:border-ring focus-visible:outline-none"
            >
              <img
                src={mediaUrl(item.variants?.thumb ?? item.path)}
                alt=""
                className="size-full object-cover"
                loading="lazy"
              />
            </button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
