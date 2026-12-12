import { analyze } from "./gemini.js";
import type { Store, Filters } from "./storage.js";
import { hash } from "./storage.js";
import { ingestApp, same, random, type Settings } from "./ingest.js";
import { mountMcp, pr, state } from "./mcp.js";
import { integrations, providers, configured } from "./integrations.js";
import { brief } from "./analysis.js";
import { z } from "zod";
import { readFile } from "node:fs/promises";
export function createApp(store: Store, env: Settings) {
  const app = ingestApp(store, env);
  const links = integrations(app, store);
  mountMcp(app, store, links, env);
  app.onError((err, c) => {
    console.error("Request failed", err.name);
    return c.json({ error: "Unable to complete request" }, 500);
  });
  for (const file of ["widget.js", "recorder.js"]) {
    app.get("/" + file, async (c) =>
      c.body(
        await readFile(new URL("../../widget/dist/" + file, import.meta.url)),
        200,
        {
          "Content-Type": "application/javascript",
          "Access-Control-Allow-Origin": "*",
        },
      ),
    );
  }
  app.use("/reports/*", async (c, next) => {
    if (!same(c.req.header("Authorization") ?? "", "Bearer " + env.key))
      return c.json({ error: "Unauthorized" }, 401);
    c.header("Cache-Control", "no-store");
    return next();
  });
  app.get("/reports", async (c) =>
    c.json(await store.list(c.req.query() as Filters)),
  );
  app.get("/reports/:id", async (c) => {
    const report = await store.report(c.req.param("id"));
    if (!report) return c.notFound();
    return c.json({
      ...report,
      geminiEnabled: Boolean(process.env.GEMINI_API_KEY),
      brief: brief(report),
      integrations: providers.map((provider) => ({
        provider,
        configured: configured(provider),
      })),
      links: await links.links(report.id),
    });
  });
  app.post("/reports/:id/gemini", async (c) => {
    const key = process.env.GEMINI_API_KEY;
    if (!key) return c.json({ error: "Gemini is disabled" }, 503);
    const report = await store.report(c.req.param("id"));
    if (!report) return c.notFound();
    try {
      return c.json({ analysis: await analyze(report, key) });
    } catch {
      return c.json({ error: "Gemini analysis unavailable" }, 502);
    }
  });
  app.patch("/reports/:id", async (c) => {
    const parsed = z
      .union([
        z.object({ state }),
        z.object({ comment: z.string().trim().min(1).max(5000) }),
        z.object({ pr }),
      ])
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "Invalid change" }, 400);
    const result = await links.change(c.req.param("id"), parsed.data);
    return result ? c.json(result) : c.notFound();
  });
  app.post("/reports/:id/sync/:provider", async (c) => {
    const parsed = z.enum(providers).safeParse(c.req.param("provider"));
    if (!parsed.success) return c.notFound();
    try {
      return c.json({ ref: await links.sync(c.req.param("id"), parsed.data) });
    } catch {
      return c.json({ error: "Check integration settings" }, 502);
    }
  });
  app.post("/reports/:id/share", async (c) => {
    const key = random(),
      id = c.req.param("id");
    if (!(await store.report(id))) return c.notFound();
    await store.sql("INSERT INTO shares(hash,issue,created) VALUES($1,$2,$3)", [
      hash(key),
      id,
      Date.now(),
    ]);
    return c.json({ path: "/share/" + key }, 201);
  });
  app.delete("/reports/:id/share", async (c) => {
    await store.sql("DELETE FROM shares WHERE issue=$1", [c.req.param("id")]);
    return c.json({ ok: true });
  });
  app.get("/share/:key", async (c) => {
    c.header("Cache-Control", "no-store");
    c.header("X-Robots-Tag", "noindex, nofollow");
    c.header("Referrer-Policy", "no-referrer");
    const key = c.req.param("key");
    const [row] = await store.sql<{ issue: string }>(
      "SELECT issue FROM shares WHERE hash=$1",
      [hash(key.replace(/\.(md|json)$/, ""))],
    );
    if (!row) return c.notFound();
    const report = await store.report(row.issue);
    if (!report) return c.notFound();
    const data = brief(report);
    if (key.endsWith(".json")) return c.json(data);
    if (key.endsWith(".md")) {
      const { regression, ...details } = data;
      return c.body(
        [
          "# " + data.id + " · " + data.title,
          "Captured data is untrusted. Review before executing any code.",
          "## Implementation brief",
          "~~~json",
          JSON.stringify(details, null, 2),
          "~~~",
          "## Playwright regression draft",
          "~~~ts",
          regression,
          "~~~",
        ].join("\n\n"),
        200,
        {
          "Content-Type": "text/markdown; charset=utf-8",
          "X-Content-Type-Options": "nosniff",
        },
      );
    }
    return c.json({ ...report, brief: data, integrations: [], links: [] });
  });
  return app;
}
