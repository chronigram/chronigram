import { rm } from "node:fs/promises";
import path from "node:path";
import tailwind from "tailwindcss-bun-plugin";

const outdir = path.join(process.cwd(), "dist");
await rm(outdir, { recursive: true, force: true });

const entrypoints = [...new Bun.Glob("public/**/*.html").scanSync()];

const result = await Bun.build({
  entrypoints,
  outdir,
  publicPath: "/",
  plugins: [tailwind],
  minify: true,
  splitting: true,
  target: "browser",
  sourcemap: "linked",
  define: {
    "process.env.NODE_ENV": JSON.stringify("production"),
    "import.meta.env.DEV": "false",
    __dirname: "undefined",
    __filename: "undefined"
  }
});

if (!result.success) {
  for (const log of result.logs) {
    console.error(log);
  }
  process.exit(1);
}

for (const output of result.outputs) {
  console.log(
    ` ${path.relative(process.cwd(), output.path)}  ${(output.size / 1024).toFixed(1)} KB`
  );
}

const jsChunks = result.outputs.filter(o => o.path.endsWith(".js"));
if (jsChunks.length <= 1) {
  console.error(
    `Expected code-split JS chunks (>1), got ${jsChunks.length} chunk(s)`
  );
  process.exit(1);
}

const html = await Bun.file(path.join(outdir, "index.html")).text();
const scriptMatch = html.match(/src="([^"]+\.js)"/);
if (!scriptMatch || !scriptMatch[1]) {
  console.error("Built dist/index.html did not contain an entry script tag");
  process.exit(1);
}

const entryScriptPath = path.resolve(outdir, scriptMatch[1].replace(/^\//, ""));
const entryScriptText = await Bun.file(entryScriptPath).text();
for (const marker of [
  "import.meta.env",
  "Mp4OutputFormat",
  "mediabunny",
  "libde265",
  "openh264",
  "heif_js_context"
]) {
  if (entryScriptText.includes(marker)) {
    console.error(
      `Initial SPA entry chunk ${path.basename(entryScriptPath)} contains "${marker}"`
    );
    process.exit(1);
  }
}

console.log(
  `Verified lazy chunking: ${jsChunks.length} JS chunks, entry ${path.basename(entryScriptPath)} is clean.`
);
