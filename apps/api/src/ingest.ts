import { Hono } from "hono";
import { cors } from "hono/cors";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { gunzipSync } from "node:zlib";
import { TraceMap, type EncodedSourceMap } from "@jridgewell/trace-mapping";
import type { Capture } from "@tracepin/capture-core";
import type { Store } from "./storage.js";
const id = z.string().regex(/^[\w.-]{1,80}$/);
const event = z.object({
  at: z.number().int().min(0).max(8640000000000000),
  kind: z.enum(["console", "error", "network", "screenshot", "rage", "action"]),
  message: z.string(),
  level: z.string().optional(),
  selector: z.string().optional(),
  method: z.string().optional(),
  status: z.number().optional(),
  url: z.string().optional(),
  duration: z.number().optional(),
  stack: z.string().optional(),
  errorType: z.string().optional(),
  image: z
    .string()
    .regex(/^data:image\/(?:png|jpeg);base64,[\w+/=]+$/)
    .optional(),
  detail: z.unknown().optional(),
});
const capture = z.object({
  project: id,
  title: z.string().trim().min(1).max(200),
  description: z.string().max(5000),
  mode: z.string(),
  url: z.url({ protocol: /^https?$/ }),
  debugId: id.optional(),
  context: z.object({
    selector: z.string(),
    parentHTML: z.string(),
    styles: z.record(z.string(), z.string()),
    component: z.string().nullable(),
    viewport: z.object({
      width: z.number(),
      height: z.number(),
      breakpoint: z.string(),
    }),
    x: z.number(),
    y: z.number(),
  }),
  events: z.array(event).max(10000),
  replay: z.array(
    z.looseObject({
      type: z.number().int().min(0).max(6),
      timestamp: z.number(),
      data: z.object({}).loose(),
    }),
  ),
});
export type Settings = {
  key: string;
  readonlyKey: string;
  secret: string;
  projects: string[];
  origins: string[];
  baseUrl: string;
};
export const same = (a: string, b: string) =>
  a.length > 0 &&
  Buffer.byteLength(a) === Buffer.byteLength(b) &&
  timingSafeEqual(Buffer.from(a), Buffer.from(b));
export const random = () => randomBytes(32).toString("base64url");
export function ingestApp(store: Store, env: Settings) {
  const app = new Hono();
  const signature = (data: string) =>
    createHmac("sha256", env.secret).update(data).digest("base64url");
  const allowed = (origin: string) => !origin || env.origins.includes(origin);
  app.use("*", bodyLimit({ maxSize: 16 * 1024 * 1024 }));
  app.use(
    "/v1/*",
    cors({
      origin: (o) => (allowed(o) ? o : null),
      allowHeaders: ["Authorization", "Content-Type"],
      allowMethods: ["POST", "OPTIONS"],
    }),
  );
  app.get("/health", (c) => c.json({ ok: true }));
  app.post("/v1/token", async (c) => {
    const origin = c.req.header("Origin") ?? "";
    const data = z
      .object({ project: id })
      .safeParse(await c.req.json().catch(() => null));
    if (
      !data.success ||
      !env.projects.includes(data.data.project) ||
      !allowed(origin)
    )
      return c.json({ error: "Project or origin rejected" }, 403);
    const expires = Date.now() + 60_000;
    const payload = Buffer.from(
      JSON.stringify({
        project: data.data.project,
        origin,
        expires,
        nonce: random(),
      }),
    ).toString("base64url");
    c.header("Cache-Control", "no-store");
    return c.json({ token: payload + "." + signature(payload), expires });
  });
  app.post("/v1/ingest", async (c) => {
    const [payload, sig] =
      c.req
        .header("Authorization")
        ?.match(/^Bearer ([\w-]+)\.([\w-]+)$/)
        ?.slice(1) ?? [];
    if (!payload || !sig || !same(signature(payload), sig))
      return c.json({ error: "Invalid token" }, 401);
    const token = JSON.parse(Buffer.from(payload, "base64url").toString());
    if (
      token.expires <= Date.now() ||
      token.origin !== (c.req.header("Origin") ?? "")
    )
      return c.json({ error: "Expired or invalid origin" }, 401);
    let raw: unknown;
    try {
      raw = JSON.parse(
        gunzipSync(Buffer.from(await c.req.arrayBuffer()), {
          maxOutputLength: 48 * 1024 * 1024,
        }).toString(),
      );
    } catch {
      return c.json({ error: "Expected gzipped JSON" }, 400);
    }
    const parsed = capture.safeParse(raw);
    if (!parsed.success || parsed.data.project !== token.project)
      return c.json({ error: "Invalid capture or project" }, 400);
    return c.json(await store.ingest(parsed.data as Capture), 201);
  });
  app.post("/v1/maps/:project/:debugId", async (c) => {
    if (!same(c.req.header("Authorization") ?? "", "Bearer " + env.key))
      return c.json({ error: "Unauthorized" }, 401);
    const { project, debugId } = c.req.param();
    const parsed = z
      .object({
        version: z.literal(3),
        mappings: z.string(),
        sources: z.array(z.string()),
        names: z.array(z.string()).default([]),
        file: z.string().optional(),
        sourceRoot: z.string().optional(),
        debug_id: id.optional(),
        debugId: id.optional(),
      })
      .safeParse(await c.req.json().catch(() => null));
    if (
      !parsed.success ||
      !id.safeParse(debugId).success ||
      !env.projects.includes(project) ||
      (parsed.data.debug_id ?? parsed.data.debugId ?? debugId) !== debugId
    )
      return c.json({ error: "Invalid map or Debug ID" }, 400);
    const raw = parsed.data as EncodedSourceMap;
    try {
      new TraceMap(raw);
    } catch {
      return c.json({ error: "Invalid map" }, 400);
    }
    await store.uploadMap(project, debugId, raw as EncodedSourceMap);
    return c.json({ debugId }, 201);
  });
  return app;
}
