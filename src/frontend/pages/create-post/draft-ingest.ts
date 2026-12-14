import { loadImageSize } from "@/frontend/components/crop/crop-image";
import { convertHeicFile } from "@/frontend/components/upload-manager/image/heic";
import { captureVideoPoster } from "@/frontend/components/upload-manager/video/poster";
import { readDevVideoOverrides } from "@/frontend/components/upload-manager/video/tiers";
import {
  evaluatePickedVideoPolicy,
  isAbortError,
  sniffAnimatedImage,
  type SelectedImage
} from "@/frontend/pages/create-post/draft-media";
import type { DraftMediaResources } from "@/frontend/pages/create-post/hooks/useDraftMediaResources";
import {
  HEIC_CONVERSION_FAILED_MESSAGE,
  VIDEO_UNDECODABLE_MESSAGE
} from "@/shared/media";

export type IngestEntry = {
  image: SelectedImage;
  isHeic: boolean;
};

type IngestDeps = {
  resources: DraftMediaResources;
  updateItemById: (
    id: string,
    updater: (item: SelectedImage) => SelectedImage
  ) => void;
  rejectAndRemoveItem: (id: string, fileName: string, reason: string) => void;
};

type VideoModulesPromise = Promise<
  [
    typeof import("@/frontend/components/upload-manager/video/probe"),
    typeof import("@/frontend/components/upload-manager/video/capabilities")
  ]
>;

export function ingestSelectedItems(
  entries: IngestEntry[],
  deps: IngestDeps
): void {
  let videoModulesPromise: VideoModulesPromise | null = null;

  for (const entry of entries) {
    const img = entry.image;
    if (img.kind === "video") {
      videoModulesPromise ??= Promise.all([
        import("@/frontend/components/upload-manager/video/probe"),
        import("@/frontend/components/upload-manager/video/capabilities")
      ]);
      ingestVideoItem(img, videoModulesPromise, deps);
    } else if (entry.isHeic) {
      ingestHeicItem(img, deps);
    } else {
      ingestStaticImageItem(img, deps);
    }
  }
}

function ingestVideoItem(
  img: SelectedImage,
  videoModulesPromise: VideoModulesPromise,
  deps: IngestDeps
): void {
  captureVideoPoster(img.originalFile)
    .then(({ poster, meta }) => {
      if (!deps.resources.hasItem(img.id)) {
        return;
      }
      let posterUrl: string | null = null;
      if (poster) {
        posterUrl = URL.createObjectURL(poster);
        deps.resources.replacePreviewWithPoster(img.id, posterUrl);
      }
      deps.updateItemById(img.id, item => {
        const next = { ...item };
        if (poster && posterUrl) {
          next.posterFile = poster;
          next.posterUrl = posterUrl;
          next.previewUrl = posterUrl;
        }
        if (meta) {
          if (Number.isFinite(meta.duration) && meta.duration > 0) {
            next.duration = meta.duration;
          }
          if (meta.width > 0 && meta.height > 0) {
            next.crop = {
              ...next.crop,
              mediaSize: { width: meta.width, height: meta.height }
            };
          }
        }
        return next;
      });
    })
    .catch(() => {});

  const controller = deps.resources.createProbeController(img.id);

  void (async () => {
    try {
      const [{ probeVideo }, { probeVideoCapabilities }] =
        await videoModulesPromise;
      if (controller.signal.aborted) return;

      const [probe, deviceCaps] = await Promise.all([
        probeVideo(img.originalFile, controller.signal),
        probeVideoCapabilities()
      ]);
      if (controller.signal.aborted) return;

      const overrides = readDevVideoOverrides();
      const result = evaluatePickedVideoPolicy(probe, deviceCaps, overrides);

      if (!result.ok) {
        deps.rejectAndRemoveItem(img.id, img.originalFile.name, result.reason);
        return;
      }

      deps.updateItemById(img.id, item => ({
        ...item,
        probing: false,
        videoProbe: probe,
        slowOptimizeWarning: result.slowOptimizeWarning,
        duration: item.duration ?? result.duration,
        crop: {
          ...item.crop,
          mediaSize: item.crop.mediaSize ?? result.mediaSize
        }
      }));
    } catch (err) {
      if (controller.signal.aborted || isAbortError(err)) {
        return;
      }
      deps.rejectAndRemoveItem(
        img.id,
        img.originalFile.name,
        VIDEO_UNDECODABLE_MESSAGE
      );
    } finally {
      deps.resources.clearProbeController(img.id, controller);
    }
  })();
}

function ingestHeicItem(img: SelectedImage, deps: IngestDeps): void {
  const controller = deps.resources.createProbeController(img.id);

  void (async () => {
    try {
      const {
        file: converted,
        width,
        height
      } = await convertHeicFile(img.originalFile, {
        signal: controller.signal
      });
      if (controller.signal.aborted || !deps.resources.hasItem(img.id)) {
        return;
      }

      const previewUrl = URL.createObjectURL(converted);
      deps.resources.registerUrls(img.id, previewUrl, null);

      deps.updateItemById(img.id, item => ({
        ...item,
        originalFile: converted,
        previewUrl,
        probing: false,
        crop: {
          ...item.crop,
          mediaSize: { width, height }
        }
      }));
    } catch (err) {
      if (controller.signal.aborted || isAbortError(err)) {
        return;
      }
      const reason =
        err instanceof Error && err.message
          ? err.message
          : HEIC_CONVERSION_FAILED_MESSAGE;
      deps.rejectAndRemoveItem(img.id, img.originalFile.name, reason);
    } finally {
      deps.resources.clearProbeController(img.id, controller);
    }
  })();
}

function ingestStaticImageItem(img: SelectedImage, deps: IngestDeps): void {
  loadImageSize(img.previewUrl)
    .then(dims => {
      deps.updateItemById(img.id, item =>
        item.crop.mediaSize === null
          ? { ...item, crop: { ...item.crop, mediaSize: dims } }
          : item
      );
    })
    .catch(() => {});
  sniffAnimatedImage(img.originalFile)
    .then(animated => {
      if (!animated) {
        return;
      }
      if (!deps.resources.hasItem(img.id)) {
        return;
      }
      deps.updateItemById(img.id, item => ({ ...item, animated: true }));
    })
    .catch(() => {});
}
