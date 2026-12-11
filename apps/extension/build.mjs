import { build } from "esbuild";
import { readFile, copyFile } from "node:fs/promises";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const options = {
  bundle: true,
  format: "iife",
  target: "chrome120",
  minify: true,
};
const viewer = await build({
  ...options,
  entryPoints: ["src/viewer.ts"],
  write: false,
});
const css = await readFile(
  require.resolve("@rrweb/replay/dist/style.css"),
  "utf8",
);
await build({
  ...options,
  entryPoints: ["src/worker.ts", "src/popup.ts", "src/probe.ts"],
  outdir: "dist",
  define: {
    VIEWER: JSON.stringify(viewer.outputFiles[0].text),
    PLAYER_STYLE: JSON.stringify(css),
  },
});
for (const file of ["manifest.json", "popup.html"])
  await copyFile(file, "dist/" + file);
