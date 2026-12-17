/// <reference path="./assets.d.ts" />

/**
 * Static public assets embedded into the server binary via Bun's `type: "file"` imports.
 *
 * Contract:
 * - At dev runtime: `import ... with { type: "file" }` resolves to the absolute module-relative
 *   disk path (cwd-independent, readable by Bun.file from any working directory).
 * - In a compiled binary (`bun build --compile`): the import resolves to an internal `$bunfs/...`
 *   path that Bun.file reads from the embedded store.
 * - Never use a bare string literal (e.g. `Bun.file("public/favicon.ico")`), which is cwd-relative
 *   and 404s when the app is run from any directory other than the repository root.
 */

import openh264Wasm from "@enaium/openh264-kmp/openh264_wasm.wasm" with { type: "file" };
import libde265Mjs from "@yume-chan/libde265/libde265.mjs" with { type: "file" };
import libde265Wasm from "@yume-chan/libde265/libde265.wasm" with { type: "file" };
import h264Web from "h264-mp4-encoder/embuild/dist/h264-mp4-encoder.web.js" with { type: "file" };
import libheifBundleMjs from "libheif-js/libheif-wasm/libheif-bundle.mjs" with { type: "file" };

import androidChrome192 from "../../../public/android-chrome-192x192.png" with { type: "file" };
import androidChrome512 from "../../../public/android-chrome-512x512.png" with { type: "file" };
import appleTouchIcon from "../../../public/apple-touch-icon.png" with { type: "file" };
import favicon16 from "../../../public/favicon-16x16.png" with { type: "file" };
import favicon32 from "../../../public/favicon-32x32.png" with { type: "file" };
import faviconIco from "../../../public/favicon.ico" with { type: "file" };
import iconMaskable192 from "../../../public/icon-maskable-192x192.png" with { type: "file" };
import iconMaskable512 from "../../../public/icon-maskable-512x512.png" with { type: "file" };
import letterboxPreview from "../../../public/letterbox-preview.jpg" with { type: "file" };
import logoSvg from "../../../public/logo.svg" with { type: "file" };
import logotypeDarkSvg from "../../../public/logotype-dark.svg" with { type: "file" };
import logotypeGradientSvg from "../../../public/logotype-gradient.svg" with { type: "file" };
import logotypeMonochromeSvg from "../../../public/logotype-monochrome.svg" with { type: "file" };
import logotypeSvg from "../../../public/logotype.svg" with { type: "file" };
import siteWebmanifest from "../../../public/site.webmanifest" with { type: "file" };
import h264Worker from "../../../public/vendor/video/h264-worker.js" with { type: "file" };

export const publicAssetRoutes: Record<string, () => Response> = Object.assign(
  Object.create(null) as Record<string, () => Response>,
  {
    "/favicon.ico": () => new Response(Bun.file(faviconIco)),
    "/logo.svg": () =>
      new Response(Bun.file(logoSvg), {
        headers: { "content-type": "image/svg+xml; charset=utf-8" }
      }),
    "/logotype.svg": () =>
      new Response(Bun.file(logotypeSvg), {
        headers: { "content-type": "image/svg+xml; charset=utf-8" }
      }),
    "/logotype-dark.svg": () =>
      new Response(Bun.file(logotypeDarkSvg), {
        headers: { "content-type": "image/svg+xml; charset=utf-8" }
      }),
    "/logotype-gradient.svg": () =>
      new Response(Bun.file(logotypeGradientSvg), {
        headers: { "content-type": "image/svg+xml; charset=utf-8" }
      }),
    "/logotype-monochrome.svg": () =>
      new Response(Bun.file(logotypeMonochromeSvg), {
        headers: { "content-type": "image/svg+xml; charset=utf-8" }
      }),
    "/favicon-32x32.png": () => new Response(Bun.file(favicon32)),
    "/favicon-16x16.png": () => new Response(Bun.file(favicon16)),
    "/apple-touch-icon.png": () => new Response(Bun.file(appleTouchIcon)),
    "/android-chrome-192x192.png": () =>
      new Response(Bun.file(androidChrome192)),
    "/android-chrome-512x512.png": () =>
      new Response(Bun.file(androidChrome512)),
    "/icon-maskable-192x192.png": () => new Response(Bun.file(iconMaskable192)),
    "/icon-maskable-512x512.png": () => new Response(Bun.file(iconMaskable512)),
    "/site.webmanifest": () =>
      new Response(Bun.file(siteWebmanifest), {
        headers: {
          "content-type": "application/manifest+json; charset=utf-8"
        }
      }),
    "/letterbox-preview.jpg": () => new Response(Bun.file(letterboxPreview)),
    "/vendor/video/libde265.mjs": () =>
      new Response(Bun.file(libde265Mjs), {
        headers: { "content-type": "text/javascript; charset=utf-8" }
      }),
    "/vendor/video/libde265.wasm": () =>
      new Response(Bun.file(libde265Wasm), {
        headers: { "content-type": "application/wasm" }
      }),
    "/vendor/video/openh264.wasm": () =>
      new Response(Bun.file(openh264Wasm), {
        headers: { "content-type": "application/wasm" }
      }),
    "/vendor/video/h264-mp4-encoder.web.js": () =>
      new Response(Bun.file(h264Web), {
        headers: { "content-type": "text/javascript; charset=utf-8" }
      }),
    "/vendor/video/h264-worker.js": () =>
      // Bun's `with { type: "file" }` resolves to a path string at runtime,
      // while TS `allowJs` types the relative `.js` import as a module namespace.
      new Response(Bun.file(h264Worker as unknown as string), {
        headers: { "content-type": "text/javascript; charset=utf-8" }
      }),
    "/vendor/image/libheif-bundle.mjs": () =>
      new Response(Bun.file(libheifBundleMjs), {
        headers: { "content-type": "text/javascript; charset=utf-8" }
      })
  }
);
