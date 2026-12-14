import { useEffect, useRef } from "react";

type StoredUrls = {
  previewUrl: string;
  posterUrl: string | null;
};

function revokeStoredUrls(urls: StoredUrls) {
  if (urls.previewUrl) {
    URL.revokeObjectURL(urls.previewUrl);
  }
  if (urls.posterUrl && urls.posterUrl !== urls.previewUrl) {
    URL.revokeObjectURL(urls.posterUrl);
  }
}

export type DraftMediaResources = {
  registerUrls: (
    id: string,
    previewUrl: string,
    posterUrl?: string | null
  ) => void;
  hasItem: (id: string) => boolean;
  replacePreviewWithPoster: (id: string, posterUrl: string) => void;
  revokeUrls: (id: string) => void;
  createProbeController: (id: string) => AbortController;
  clearProbeController: (id: string, controller: AbortController) => void;
  abortProbe: (id: string) => void;
  disposeAll: () => void;
};

export function useDraftMediaResources(): DraftMediaResources {
  const urlsRef = useRef(new Map<string, StoredUrls>());
  const probeControllersRef = useRef(new Map<string, AbortController>());
  const controllerRef = useRef<DraftMediaResources | null>(null);

  if (controllerRef.current === null) {
    controllerRef.current = {
      registerUrls(id, previewUrl, posterUrl = null) {
        urlsRef.current.set(id, { previewUrl, posterUrl });
      },
      hasItem(id) {
        return urlsRef.current.has(id);
      },
      replacePreviewWithPoster(id, posterUrl) {
        const prevUrls = urlsRef.current.get(id);
        if (prevUrls) {
          revokeStoredUrls(prevUrls);
        }
        urlsRef.current.set(id, { previewUrl: posterUrl, posterUrl });
      },
      revokeUrls(id) {
        const urls = urlsRef.current.get(id);
        if (!urls) return;
        revokeStoredUrls(urls);
        urlsRef.current.delete(id);
      },
      createProbeController(id) {
        const controller = new AbortController();
        probeControllersRef.current.set(id, controller);
        return controller;
      },
      clearProbeController(id, controller) {
        if (probeControllersRef.current.get(id) === controller) {
          probeControllersRef.current.delete(id);
        }
      },
      abortProbe(id) {
        const controller = probeControllersRef.current.get(id);
        if (!controller) return;
        controller.abort();
        probeControllersRef.current.delete(id);
      },
      disposeAll() {
        for (const probe of probeControllersRef.current.values()) {
          probe.abort();
        }
        probeControllersRef.current.clear();
        for (const urls of urlsRef.current.values()) {
          revokeStoredUrls(urls);
        }
        urlsRef.current.clear();
      }
    };
  }

  const controller = controllerRef.current;

  useEffect(() => () => controller.disposeAll(), [controller]);

  return controller;
}
