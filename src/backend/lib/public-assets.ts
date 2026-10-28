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

import androidChrome192 from "../../../public/android-chrome-192x192.png" with { type: "file" };
import androidChrome512 from "../../../public/android-chrome-512x512.png" with { type: "file" };
import appleTouchIcon from "../../../public/apple-touch-icon.png" with { type: "file" };
import favicon16 from "../../../public/favicon-16x16.png" with { type: "file" };
import favicon32 from "../../../public/favicon-32x32.png" with { type: "file" };
import faviconIco from "../../../public/favicon.ico" with { type: "file" };
import letterboxPreview from "../../../public/letterbox-preview.jpg" with { type: "file" };
import siteWebmanifest from "../../../public/site.webmanifest" with { type: "file" };

export const publicAssetRoutes: Record<string, () => Response> = {
  "/favicon.ico": () => new Response(Bun.file(faviconIco)),
  "/favicon-32x32.png": () => new Response(Bun.file(favicon32)),
  "/favicon-16x16.png": () => new Response(Bun.file(favicon16)),
  "/apple-touch-icon.png": () => new Response(Bun.file(appleTouchIcon)),
  "/android-chrome-192x192.png": () => new Response(Bun.file(androidChrome192)),
  "/android-chrome-512x512.png": () => new Response(Bun.file(androidChrome512)),
  "/site.webmanifest": () => new Response(Bun.file(siteWebmanifest)),
  "/letterbox-preview.jpg": () => new Response(Bun.file(letterboxPreview))
};
