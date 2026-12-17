import { expect, test } from "bun:test";
import path from "node:path";

import { publicAssetRoutes } from "./public-assets";

const publicDir = path.resolve(import.meta.dir, "../../../public");

const VENDOR_ASSET_EXPECTATIONS = [
  {
    route: "/vendor/video/libde265.mjs",
    contentType: "text/javascript; charset=utf-8"
  },
  {
    route: "/vendor/video/libde265.wasm",
    contentType: "application/wasm"
  },
  {
    route: "/vendor/video/openh264.wasm",
    contentType: "application/wasm"
  },
  {
    route: "/vendor/video/h264-mp4-encoder.web.js",
    contentType: "text/javascript; charset=utf-8"
  },
  {
    route: "/vendor/video/h264-worker.js",
    contentType: "text/javascript; charset=utf-8"
  },
  {
    route: "/vendor/image/libheif-bundle.mjs",
    contentType: "text/javascript; charset=utf-8"
  }
] as const;

test("publicAssetRoutes serves all 6 video and image vendor assets with valid MIME types", async () => {
  for (const { route, contentType } of VENDOR_ASSET_EXPECTATIONS) {
    const handler = publicAssetRoutes[route];
    expect(typeof handler).toBe("function");
    const response = handler!();
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe(contentType);
    const body = await response.arrayBuffer();
    expect(body.byteLength).toBeGreaterThan(0);
  }
});

test("publicAssetRoutes serves logo and logotype SVGs with SVG MIME type", async () => {
  for (const route of [
    "/logo.svg",
    "/logotype.svg",
    "/logotype-dark.svg",
    "/logotype-gradient.svg",
    "/logotype-monochrome.svg"
  ]) {
    const handler = publicAssetRoutes[route];
    expect(typeof handler).toBe("function");
    const response = handler!();
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe(
      "image/svg+xml; charset=utf-8"
    );
    const body = await response.text();
    expect(body).toContain("<svg");
  }
});

test("publicAssetRoutes returns undefined for unknown and prototype keys", () => {
  expect(publicAssetRoutes["/vendor/video/missing.js"]).toBeUndefined();
  expect(publicAssetRoutes["constructor"]).toBeUndefined();
  expect(publicAssetRoutes["__proto__"]).toBeUndefined();
  expect(publicAssetRoutes["toString"]).toBeUndefined();
  expect(publicAssetRoutes["hasOwnProperty"]).toBeUndefined();
});

test("manifest icons have publicAssetRoutes entries and HTML links resolve", async () => {
  const html = await Bun.file(path.join(publicDir, "index.html")).text();
  const htmlLinks = [...html.matchAll(/<link\b[^>]*\bhref="(\.\/[^"]*)"/g)].map(
    match => match[1]!
  );
  expect(htmlLinks.length).toBeGreaterThan(0);
  for (const href of htmlLinks) {
    expect(await Bun.file(path.join(publicDir, href.slice(2))).exists()).toBe(
      true
    );
  }

  const manifest = (await Bun.file(
    path.join(publicDir, "site.webmanifest")
  ).json()) as { icons?: { src?: string }[] };
  const iconSrcs = (manifest.icons ?? [])
    .map(icon => icon.src)
    .filter((src): src is string => typeof src === "string");
  expect(iconSrcs.length).toBeGreaterThan(0);
  expect(
    iconSrcs.filter(src => !Object.hasOwn(publicAssetRoutes, src))
  ).toEqual([]);
});
