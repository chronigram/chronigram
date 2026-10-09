import type { MediaView } from "@/backend/modules/media/model";
import { MediaImage } from "@/frontend/components/media/MediaImage";
import { mediaAspectRatio, mediaHeight } from "@/frontend/lib/media";

export function CommentMedia({ media }: { media: MediaView }) {
  const ratio = mediaAspectRatio(media);
  const height = mediaHeight(media);

  return (
    <div
      className="relative mt-1.5 max-h-60 max-w-full overflow-hidden rounded-lg bg-muted/30"
      style={{
        aspectRatio: ratio,
        height
      }}
    >
      <MediaImage
        media={media}
        variant="small"
        alt="Attached image"
        fit="contain"
      />
    </div>
  );
}
