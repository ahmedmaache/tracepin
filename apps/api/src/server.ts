import { serve } from "@hono/node-server";
import { mkdir } from "node:fs/promises";
import { openStore } from "./storage.js";
import { createApp } from "./app.js";
import { seed } from "./seed.js";
const e = process.env;
const dir = e.DATA_DIR ?? ".data";
await mkdir(dir, { recursive: true });
const key = e.API_KEY,
  readonlyKey = e.READONLY_KEY,
  secret = e.INGEST_SECRET;
if (!key || !secret || !readonlyKey || key === readonlyKey)
  throw Error("Set distinct API_KEY and READONLY_KEY plus INGEST_SECRET");
const store = await openStore({
  dir,
  ...(e.DATABASE_URL ? { database: e.DATABASE_URL } : {}),
  ...(e.S3_BUCKET ? { bucket: e.S3_BUCKET } : {}),
  ...(e.S3_ENDPOINT ? { endpoint: e.S3_ENDPOINT } : {}),
});
if (e.SEED_DEMO === "true" && !(await store.list()).length) await seed(store);
const port = Number(e.API_PORT ?? 3100);
const app = createApp(store, {
  key,
  readonlyKey,
  secret,
  baseUrl: e.API_BASE_URL ?? "http://localhost:" + port,
  origins: e.ALLOWED_ORIGINS?.split(",") ?? [],
  projects: (e.PROJECTS ?? "demo").split(","),
});
const server = serve(
  { fetch: app.fetch, port, hostname: e.API_HOST ?? "127.0.0.1" },
  () => console.log("Tracepin API listening on port", port),
);
for (const signal of ["SIGINT", "SIGTERM"])
  process.once(signal, () =>
    server.close(async () => {
      await store.close();
      process.exit(0);
    }),
  );
