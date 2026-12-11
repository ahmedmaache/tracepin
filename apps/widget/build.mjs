import { build } from "esbuild";
import { gzipSync } from "node:zlib";
import { readFile } from "node:fs/promises";
await build({
  entryPoints: ["src/widget.ts", "src/recorder.ts"],
  outdir: "dist",
  format: "iife",
  bundle: true,
  minify: true,
  target: "chrome110",
});
const size = gzipSync(await readFile("dist/widget.js")).length;
console.log("Guest widget gzip bytes", size);
if (size >= 15000) throw Error("Widget exceeds budget");
