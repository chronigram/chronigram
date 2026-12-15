import { Database } from "bun:sqlite";
import fs from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import path from "node:path";

import pkg from "../package.json";
import { migrationsManifest } from "../src/backend/db/migrations.generated";

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, "127.0.0.1", () => {
      const port = (srv.address() as net.AddressInfo).port;
      srv.close(() => resolve(port));
    });
    srv.on("error", reject);
  });
}

async function waitForHealth(
  port: number,
  timeoutMs = 15000
): Promise<Response> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/health`);
      if (res.ok) return res;
    } catch {
      // server still starting
    }
    await Bun.sleep(100);
  }
  throw new Error(`Timeout waiting for http://127.0.0.1:${port}/health`);
}

interface SmokeOptions {
  versionOnly?: boolean;
}

export async function runSmoke(
  binPath: string,
  opts: SmokeOptions = {}
): Promise<void> {
  const resolvedBin = path.resolve(binPath);
  console.log(`Running smoke tests on: ${resolvedBin}`);

  const emptyCwd = await fs.mkdtemp(
    path.join(os.tmpdir(), "chronigram-smoke-cwd-")
  );
  const scratchDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "chronigram-smoke-data-")
  );

  try {
    // 1. --version
    const vProc = Bun.spawnSync([resolvedBin, "--version"], { cwd: emptyCwd });
    if (vProc.exitCode !== 0) {
      throw new Error(`--version exited with ${vProc.exitCode}`);
    }
    const outputVer = vProc.stdout.toString().trim();
    if (outputVer !== pkg.version) {
      throw new Error(
        `Version mismatch: expected ${pkg.version}, got ${outputVer}`
      );
    }
    console.log(`✓ --version: ${outputVer}`);

    if (opts.versionOnly) {
      console.log("Version-only smoke passed.");
      return;
    }

    // 2. migrate --data-dir
    const mProc = Bun.spawnSync(
      [resolvedBin, "migrate", "--data-dir", scratchDir],
      { cwd: emptyCwd }
    );
    if (mProc.exitCode !== 0) {
      console.error(mProc.stderr.toString());
      throw new Error(`migrate exited with ${mProc.exitCode}`);
    }

    // Check no ./data created in emptyCwd
    const cwdEntries = await fs.readdir(emptyCwd);
    if (cwdEntries.length > 0) {
      throw new Error(
        `emptyCwd was not clean after migrate: ${cwdEntries.join(", ")}`
      );
    }

    // Check migration rows
    const db = new Database(path.join(scratchDir, "chronigram.db"));
    try {
      const rows = db.query("SELECT id FROM __drizzle_migrations").all();
      if (rows.length !== migrationsManifest.length) {
        throw new Error(
          `Expected ${migrationsManifest.length} migrations, got ${rows.length}`
        );
      }
    } finally {
      db.close();
    }
    console.log(
      `✓ migrate: ${migrationsManifest.length} migrations applied, cwd clean`
    );

    // 3. bare serve + /health + SIGTERM
    const port1 = await getFreePort();
    const cleanEnv = { ...process.env };
    delete cleanEnv.BETTER_AUTH_SECRET;
    delete cleanEnv.DATABASE_URL;
    delete cleanEnv.STORAGE_LOCAL_DIR;

    const serveProc1 = Bun.spawn(
      [resolvedBin, "serve", "--port", String(port1), "--data-dir", scratchDir],
      { cwd: emptyCwd, env: cleanEnv, stdout: "pipe", stderr: "pipe" }
    );

    const health1 = await waitForHealth(port1);
    const body1 = (await health1.json()) as { status: string; version: string };
    if (body1.status !== "ok" || body1.version !== pkg.version) {
      throw new Error(`Invalid /health response: ${JSON.stringify(body1)}`);
    }

    // Verify SPA root HTML and bundled script loads without unresolved import.meta.env
    const rootRes = await fetch(`http://127.0.0.1:${port1}/`);
    if (!rootRes.ok) {
      throw new Error(`GET / failed with status ${rootRes.status}`);
    }
    const html = await rootRes.text();
    const scriptMatch = html.match(/src="([^"]+\.js)"/);
    if (!scriptMatch || !scriptMatch[1]) {
      throw new Error("SPA root HTML did not contain bundled script tag");
    }
    const scriptUrl = new URL(scriptMatch[1], `http://127.0.0.1:${port1}`).href;
    const scriptRes = await fetch(scriptUrl);
    if (!scriptRes.ok) {
      throw new Error(
        `GET ${scriptUrl} failed with status ${scriptRes.status}`
      );
    }
    const scriptText = await scriptRes.text();
    if (scriptText.includes("import.meta.env")) {
      throw new Error(
        "Bundled frontend script contains unresolved import.meta.env"
      );
    }
    for (const marker of ["heif_js_context", "__filename", "__dirname"]) {
      if (scriptText.includes(marker)) {
        throw new Error(
          `Compiled SPA script contains forbidden bundler-bleed marker "${marker}"`
        );
      }
    }
    if (/\brequire\s*(?:\.apply|\()|=>\s*require\b/.test(scriptText)) {
      throw new Error(
        "Compiled SPA script contains a folded CommonJS require reference"
      );
    }
    // Note: single-binary `bun build --compile` (`outfile`) cannot enable
    // `--splitting`, so lazy-chunk separation for mediabunny/video normalization
    // is verified by `bun run build` (`scripts/build.ts`), while the 5 video WASM/worker
    // runtime binaries and the libheif image bundle remain lazy-served under
    // `/vendor/video/*` and `/vendor/image/*` instead of being folded into the
    // initial SPA script.

    // Verify all 6 lazy video + image vendor runtime assets
    const vendorAssets = [
      { path: "/vendor/video/libde265.mjs", contentType: "text/javascript" },
      { path: "/vendor/video/libde265.wasm", contentType: "application/wasm" },
      { path: "/vendor/video/openh264.wasm", contentType: "application/wasm" },
      {
        path: "/vendor/video/h264-mp4-encoder.web.js",
        contentType: "text/javascript"
      },
      { path: "/vendor/video/h264-worker.js", contentType: "text/javascript" },
      {
        path: "/vendor/image/libheif-bundle.mjs",
        contentType: "text/javascript"
      }
    ] as const;
    for (const asset of vendorAssets) {
      const assetRes = await fetch(`http://127.0.0.1:${port1}${asset.path}`);
      if (assetRes.status !== 200) {
        throw new Error(
          `GET ${asset.path} failed with status ${assetRes.status}`
        );
      }
      const actualType = assetRes.headers.get("content-type") ?? "";
      if (!actualType.startsWith(asset.contentType)) {
        throw new Error(
          `GET ${asset.path} had content-type "${actualType}", expected "${asset.contentType}"`
        );
      }
      const body = await assetRes.arrayBuffer();
      if (body.byteLength === 0) {
        throw new Error(`GET ${asset.path} returned an empty body`);
      }
    }
    console.log(
      "✓ vendor assets: all 6 video/image routes return 200 with valid MIME"
    );

    // Verify authenticated video upload on real socket
    const loginRes = await fetch(
      `http://127.0.0.1:${port1}/api/auth/sign-in/email`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: "admin@chronigram.local",
          password: "admin123"
        })
      }
    );
    if (!loginRes.ok) {
      throw new Error(`Smoke login failed with status ${loginRes.status}`);
    }
    const cookie = loginRes.headers.get("set-cookie");
    const fixturePath = path.resolve(
      import.meta.dir,
      "../src/backend/modules/media/fixtures/video/h264.mp4"
    );
    const videoFile = Bun.file(fixturePath);
    if (await videoFile.exists()) {
      const videoBytes = await videoFile.arrayBuffer();
      const videoRes = await fetch(
        `http://127.0.0.1:${port1}/api/media/video`,
        {
          method: "POST",
          headers: {
            cookie: cookie ?? "",
            "content-type": "video/mp4",
            "content-length": String(videoBytes.byteLength)
          },
          body: videoBytes
        }
      );
      if (videoRes.status !== 201) {
        throw new Error(
          `POST /api/media/video returned status ${videoRes.status}: ${await videoRes.text()}`
        );
      }
      const videoBody = (await videoRes.json()) as any;
      if (videoBody.kind !== "video" || videoBody.width !== 1280) {
        throw new Error(
          `Unexpected video response body: ${JSON.stringify(videoBody)}`
        );
      }
      console.log("✓ video upload: accepts h264.mp4 with 201 on real socket");
    }

    serveProc1.kill("SIGTERM");
    const exit1 = await serveProc1.exited;
    if (exit1 !== 0) {
      throw new Error(`Server exited with ${exit1} on SIGTERM`);
    }

    const secretPath = path.join(scratchDir, "secret.key");
    const secret1 = await fs.readFile(secretPath, "utf-8");
    if (!secret1.trim()) {
      throw new Error("secret.key was empty");
    }
    if (process.platform !== "win32") {
      const stat = await fs.stat(secretPath);
      if ((stat.mode & 0o777) !== 0o600) {
        throw new Error(
          `secret.key mode was ${(stat.mode & 0o777).toString(8)}, expected 600`
        );
      }
    }
    console.log(
      "✓ serve boot 1: /health ok, SIGTERM clean, secret.key mode 0600"
    );

    // 4. second boot reuses secret.key
    const port2 = await getFreePort();
    const serveProc2 = Bun.spawn(
      [resolvedBin, "serve", "--port", String(port2), "--data-dir", scratchDir],
      { cwd: emptyCwd, env: cleanEnv, stdout: "pipe", stderr: "pipe" }
    );

    const health2 = await waitForHealth(port2);
    const body2 = (await health2.json()) as { status: string; version: string };
    if (body2.status !== "ok" || body2.version !== pkg.version) {
      throw new Error(`Invalid /health response: ${JSON.stringify(body2)}`);
    }

    serveProc2.kill("SIGTERM");
    const exit2 = await serveProc2.exited;
    if (exit2 !== 0) {
      throw new Error(`Server exited with ${exit2} on SIGTERM`);
    }

    const secret2 = await fs.readFile(secretPath, "utf-8");
    if (secret1 !== secret2) {
      throw new Error("secret.key changed on second boot");
    }
    console.log("✓ serve boot 2: secret.key reused unchanged");

    console.log("All smoke checks passed!");
  } finally {
    await fs.rm(emptyCwd, { recursive: true, force: true });
    await fs.rm(scratchDir, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const versionOnly = args.includes("--version-only");
  const binPathArg = args.find(a => !a.startsWith("--"));
  const binPath = binPathArg ?? "build/chronigram";

  void runSmoke(binPath, { versionOnly }).catch(err => {
    console.error("Smoke check failed:", err);
    process.exit(1);
  });
}
