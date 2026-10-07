import { CircleAlert, ImagePlus, Plus, X } from "lucide-react";

import { CropOverlay } from "@/frontend/components/crop/CropOverlay";
import { PageLayout } from "@/frontend/components/layout/PageLayout";
import { Button } from "@/frontend/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle
} from "@/frontend/components/ui/card";
import { Input } from "@/frontend/components/ui/input";
import { Textarea } from "@/frontend/components/ui/textarea";
import { useCreatePostDraft } from "@/frontend/pages/create-post/hooks/useCreatePostDraft";
import { ACCEPTED_IMAGE_TYPES_ACCEPT } from "@/shared/media";
import { MAX_CAPTION_LENGTH, MAX_MEDIA_PER_POST } from "@/shared/posts";

export function CreatePostPage() {
  const {
    images,
    activeCrop,
    rejections,
    caption,
    setCaption,
    inputRef,
    openFilePicker,
    handleSelect,
    applyCrop,
    cancelCrop,
    recrop,
    removeImage,
    clearAll,
    submit
  } = useCreatePostDraft();

  return (
    <PageLayout>
      {activeCrop && (
        <CropOverlay
          key={activeCrop.keyId}
          source={{ kind: "file", file: activeCrop.file }}
          position={activeCrop.position}
          isLast={activeCrop.isLast}
          onApply={applyCrop}
          onCancel={cancelCrop}
        />
      )}

      <Card className="w-full">
        <CardHeader>
          <CardTitle>New post</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <Input
            ref={inputRef}
            type="file"
            multiple
            accept={ACCEPTED_IMAGE_TYPES_ACCEPT}
            className="hidden"
            onChange={handleSelect}
          />

          {images.length > 0 ? (
            <div className="grid grid-cols-3 gap-2">
              {images.map(image => (
                <div key={image.id} className="group relative">
                  <button
                    type="button"
                    onClick={() => recrop(image.id)}
                    aria-label={`Crop ${image.file.name}`}
                    className="block aspect-square w-full cursor-pointer overflow-hidden rounded-lg focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
                  >
                    <img
                      src={image.previewUrl}
                      alt={image.file.name}
                      className="size-full object-cover transition-transform group-hover:scale-105"
                    />
                  </button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="icon-sm"
                    aria-label={`Remove ${image.file.name}`}
                    className="absolute top-1 right-1 size-7 rounded-full opacity-90"
                    onClick={event => {
                      event.stopPropagation();
                      removeImage(image.id);
                    }}
                  >
                    <X aria-hidden="true" className="size-3.5" />
                  </Button>
                </div>
              ))}
              {images.length < MAX_MEDIA_PER_POST && (
                <button
                  type="button"
                  onClick={openFilePicker}
                  className="grid aspect-square w-full place-items-center rounded-lg border border-dashed text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
                >
                  <Plus aria-hidden="true" className="size-6" />
                  <span className="sr-only">Add more photos</span>
                </button>
              )}
            </div>
          ) : (
            <button
              type="button"
              onClick={openFilePicker}
              className="flex aspect-video w-full flex-col items-center justify-center gap-2 rounded-lg border border-dashed text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
            >
              <ImagePlus aria-hidden="true" className="size-8" />
              <span className="text-sm font-medium">Add photos</span>
            </button>
          )}

          <Textarea
            value={caption}
            onChange={event => setCaption(event.target.value)}
            placeholder="Write a caption…"
            maxLength={MAX_CAPTION_LENGTH}
            rows={3}
            aria-label="Caption (optional)"
            className="resize-none"
          />

          {rejections.length > 0 && (
            <ul className="flex flex-col gap-2">
              {rejections.map((rejection, index) => (
                <li
                  key={`${rejection.name}-${index}`}
                  className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-2.5"
                >
                  <CircleAlert
                    aria-hidden="true"
                    className="mt-0.5 size-4 shrink-0 text-destructive"
                  />
                  <div className="min-w-0 text-sm">
                    <p className="truncate font-medium">{rejection.name}</p>
                    <p className="text-muted-foreground">{rejection.reason}</p>
                  </div>
                </li>
              ))}
            </ul>
          )}

          <div className="flex items-center justify-between">
            <Button
              type="button"
              variant="ghost"
              onClick={clearAll}
              disabled={images.length === 0}
            >
              Clear all
            </Button>
            <Button
              type="button"
              onClick={submit}
              disabled={images.length === 0}
            >
              Share
            </Button>
          </div>
        </CardContent>
      </Card>
    </PageLayout>
  );
}
