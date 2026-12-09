import { CircleAlert, ImagePlus, Loader2 } from "lucide-react";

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
import { CaptionComposer } from "@/frontend/pages/create-post/components/CaptionComposer";
import { CropFrame } from "@/frontend/pages/create-post/components/CropFrame";
import { PhotoStrip } from "@/frontend/pages/create-post/components/PhotoStrip";
import { useCreatePostDraft } from "@/frontend/pages/create-post/hooks/useCreatePostDraft";
import {
  ACCEPTED_POST_MEDIA_ACCEPT,
  VIDEO_WEBCODECS_SLOW_WARNING
} from "@/shared/media";

export function CreatePostPage() {
  const {
    images,
    selectedIndex,
    selectedImage,
    caption,
    setCaption,
    rejections,
    hasInteracted,
    isProbing,
    hasSlowOptimizeWarning,
    isSubmitting,
    submitError,
    editorOpen,
    seedVersion,
    inputRef,
    openFilePicker,
    handleSelect,
    selectImage,
    setSelectedAspectMode,
    setSelectedZoom,
    onCropChange,
    onCropComplete,
    onMediaLoaded,
    markInteracted,
    removeImage,
    clearAll,
    openEditor,
    closeEditor,
    applyEditorCrop,
    resetSelectedCrop,
    submit
  } = useCreatePostDraft();

  return (
    <PageLayout>
      {editorOpen && selectedImage && (
        <CropOverlay
          key={selectedImage.id}
          source={{ kind: "file", file: selectedImage.originalFile }}
          isAnimated={Boolean(selectedImage.animated)}
          initialCrop={
            selectedImage.crop.croppedAreaPixels
              ? {
                  mode: selectedImage.crop.mode,
                  croppedAreaPixels: selectedImage.crop.croppedAreaPixels
                }
              : undefined
          }
          applyAs="crop"
          onApply={applyEditorCrop}
          onCancel={closeEditor}
          headerLabel="Edit crop"
          applyLabel="Done"
        />
      )}

      <Card className="w-full overflow-hidden">
        <CardHeader>
          <CardTitle>New post</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <fieldset
            disabled={isSubmitting}
            className="m-0 min-w-0 border-0 p-0 flex flex-col gap-4 disabled:pointer-events-none disabled:opacity-60"
          >
            <Input
              ref={inputRef}
              type="file"
              multiple
              accept={ACCEPTED_POST_MEDIA_ACCEPT}
              className="hidden"
              onChange={handleSelect}
            />

            {images.length > 0 ? (
              <div className="flex flex-col gap-4">
                {selectedImage && (
                  <div className="-mx-6">
                    <CropFrame
                      image={selectedImage}
                      index={selectedIndex}
                      total={images.length}
                      hasInteracted={hasInteracted}
                      seedVersion={seedVersion}
                      onCropChange={onCropChange}
                      onZoomChange={setSelectedZoom}
                      onAspectChange={setSelectedAspectMode}
                      onCropComplete={onCropComplete}
                      onMediaLoaded={onMediaLoaded}
                      markInteracted={markInteracted}
                      resetSelectedCrop={resetSelectedCrop}
                      openEditor={openEditor}
                    />
                  </div>
                )}
                <PhotoStrip
                  images={images}
                  selectedIndex={selectedIndex}
                  onSelect={selectImage}
                  onRemove={removeImage}
                  onAdd={openFilePicker}
                />
              </div>
            ) : (
              <button
                type="button"
                onClick={openFilePicker}
                className="flex aspect-video w-full cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border border-dashed text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
              >
                <ImagePlus aria-hidden="true" className="size-8" />
                <span className="text-sm font-medium">
                  Add photos or videos
                </span>
              </button>
            )}

            <CaptionComposer value={caption} onChange={setCaption} />
          </fieldset>

          {hasSlowOptimizeWarning && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-2.5 text-sm text-amber-700 dark:text-amber-300">
              <CircleAlert
                aria-hidden="true"
                className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400"
              />
              <div className="min-w-0">{VIDEO_WEBCODECS_SLOW_WARNING}</div>
            </div>
          )}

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

          {submitError && (
            <div className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-2.5 text-sm text-destructive">
              <CircleAlert
                aria-hidden="true"
                className="mt-0.5 size-4 shrink-0 text-destructive"
              />
              <div className="min-w-0">{submitError}</div>
            </div>
          )}

          <div className="flex items-center justify-between">
            <Button
              type="button"
              variant="ghost"
              onClick={clearAll}
              disabled={images.length === 0 || isSubmitting}
            >
              Clear all
            </Button>
            <Button
              type="button"
              onClick={submit}
              disabled={images.length === 0 || isSubmitting || isProbing}
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="mr-1.5 size-4 animate-spin" />
                  Sharing…
                </>
              ) : (
                "Share"
              )}
            </Button>
          </div>
        </CardContent>
      </Card>
    </PageLayout>
  );
}
