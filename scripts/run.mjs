import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
const require = createRequire(import.meta.url);
if (existsSync(".env")) process.loadEnvFile(".env");
const mode = process.argv[2];
const e = process.env;
const explicitDataDir = Boolean(e.DATA_DIR);
e.DATA_DIR = resolve(e.DATA_DIR || ".data");
try {
  mkdirSync(e.DATA_DIR, { recursive: true });
} catch (err) {
  if (explicitDataDir) throw err;
  e.DATA_DIR = "/tmp/tracepin";
  mkdirSync(e.DATA_DIR, { recursive: true });
}
const keys = e.DATA_DIR + "/local.env";
const cloudRun = Boolean(e.K_SERVICE && (e.DATABASE_URL || e.TRACEPIN_ACCESS));
if (
  cloudRun &&
  (!e.DATABASE_URL ||
    (!e.DASHBOARD_PASSWORD && e.TRACEPIN_ACCESS !== "cloud-run-iam") ||
    !e.API_KEY ||
    !e.READONLY_KEY ||
    !e.INGEST_SECRET ||
    !existsSync(e.DATA_DIR + "/objects"))
)
  throw Error("Missing Cloud Run database, object mount or secrets");
if (!existsSync(keys) && !cloudRun)
  writeFileSync(
    keys,
    ["API_KEY", "READONLY_KEY", "INGEST_SECRET"]
      .map((k) => k + "=" + randomBytes(32).toString("base64url"))
      .join("\n"),
    { mode: 0o600 },
  );
if (!cloudRun) process.loadEnvFile(keys);
e.NEXT_TELEMETRY_DISABLED = "1";
e.SEED_DEMO ??= e.DATABASE_URL || e.S3_BUCKET ? "false" : "true";
e.API_BASE_URL ??= "http://127.0.0.1:" + (e.API_PORT || 3100);
e.ALLOWED_ORIGINS ??= "http://localhost:3000,http://127.0.0.1:3000";
e.ALLOWED_ORIGINS += ",chrome-extension://jnijccmpfliccgebcpbdfopcigicndlc";
const processes = [];
const launch = (name, ...args) => {
  const entry =
    name === "api"
      ? mode === "start"
        ? ["dist/server.js"]
        : [
            require.resolve("tsx/cli", {
              paths: [resolve("apps/api"), process.cwd()],
            }),
            "src/server.ts",
          ]
      : [
          require.resolve("next/dist/bin/next", {
            paths: [resolve("apps/web"), process.cwd()],
          }),
          mode === "start" ? "start" : "dev",
          ...(mode === "dev" ? ["--webpack"] : []),
          ...args,
        ];
  const proc = spawn(process.execPath, entry, {
    cwd: resolve("apps", name),
    stdio: "inherit",
    env: e,
  });
  processes.push(proc);
  proc.once("exit", (code) => stop(code ?? 0));
};
let stopping = false;
function stop(code) {
  if (stopping) return;
  stopping = true;
  for (const proc of processes)
    try {
      proc.kill("SIGTERM");
    } catch {}
  process.exitCode = code;
}
process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));
process.on("SIGHUP", () => stop(0));
launch("api");
for (let i = 0; i < 150 && !stopping; i++) {
  if (
    await fetch(e.API_BASE_URL + "/health")
      .then((r) => r.ok)
      .catch(() => false)
  ) {
    const webPort =
      mode === "dev"
        ? e.WEB_PORT || "3000"
        : e.PORT || (e.K_SERVICE ? "8080" : "3000");
    launch("web", "-p", webPort, "-H", e.WEB_HOST || "0.0.0.0");
    break;
  }
  await new Promise((r) => setTimeout(r, 250));
}
if (processes.length < 2) stop(1);
