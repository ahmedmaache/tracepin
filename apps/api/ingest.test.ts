import { beforeAll, afterAll, it, expect, vi } from "vitest";
import { gzipSync } from "node:zlib";
import { openStore, type Store } from "./src/storage.js";
import { ingestApp } from "./src/ingest.js";
import { brief } from "./src/analysis.js";
let store: Store, app: ReturnType<typeof ingestApp>;
const env = {
  secret: "test",
  key: "test-key",
  readonlyKey: "test-read",
  baseUrl: "http://localhost",
  origins: ["https://app.example"],
  projects: ["demo"],
};
beforeAll(async () => {
  store = await openStore({ dir: ":memory:" });
  app = ingestApp(store, env);
}, 30000);
afterAll(async () => store.close());
const post = (
  path: string,
  body: unknown,
  key = "",
  origin = "https://app.example",
) =>
  app.request(path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + key,
      Origin: origin,
    },
    body: Buffer.isBuffer(body) ? body : JSON.stringify(body),
  });
const payload = {
  project: "demo",
  title: "Fails to save",
  url: "https://app.example/profile",
  mode: "widget",
  description: "",
  debugId: "build42",
  context: {
    selector: "#save",
    x: 2,
    y: 1,
    styles: {},
    parentHTML: "",
    component: "Button",
    viewport: { width: 1280, height: 740, breakpoint: "desktop" },
  },
  events: [
    { at: 1000, kind: "action", message: "Click #save", selector: "#save" },
    {
      at: 1100,
      kind: "error",
      message: "Save failed",
      stack: "Error\n at https://app.example/main.js:1:1",
      errorType: "Error",
    },
  ],
  replay: [
    {
      timestamp: 900,
      type: 2,
      data: { node: { attributes: { _cssText: "body{margin:0}" } } },
    },
  ],
};
it("rejects untrusted origins and invalid, expired and incorrectly scoped ingest", async () => {
  expect(
    (await post("/v1/token", { project: "demo" }, "", "https://evil.example"))
      .status,
  ).toBe(403);
  const token = (await (await post("/v1/token", { project: "demo" })).json())
    .token;
  const clock = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 61000);
  try {
    expect((await post("/v1/ingest", {}, token)).status).toBe(401);
  } finally {
    clock.mockRestore();
  }
  expect((await post("/v1/ingest", {}, token + "x")).status).toBe(401);
  expect((await post("/v1/ingest", {}, token)).status).toBe(400);
  expect(
    (
      await post(
        "/v1/ingest",
        gzipSync(JSON.stringify({ ...payload, project: "elsewhere" })),
        token,
      )
    ).status,
  ).toBe(400);
  expect(
    (await post("/v1/ingest", {}, token, "https://elsewhere.example")).status,
  ).toBe(401);
});
it("ingests a signed gzip, resolves a Debug ID, deduplicates, reopens and drafts a test", async () => {
  const map = {
    version: 3,
    sources: ["src/Profile.tsx"],
    names: [],
    mappings: "AAAA",
    file: "main.js",
    debug_id: "build42",
  };
  expect((await post("/v1/maps/demo/build42", map)).status).toBe(401);
  expect((await post("/v1/maps/demo/build42", map, env.key)).status).toBe(201);
  const token = (await (await post("/v1/token", { project: "demo" })).json())
    .token;
  const submit = () =>
    post("/v1/ingest", gzipSync(JSON.stringify(payload)), token);
  const res = await submit();
  expect(res.status).toBe(201);
  const { id } = await res.json();
  await store.change(id, { state: "resolved", comment: "Fixed" });
  expect(await (await submit()).json()).toEqual({ id, count: 2 });
  const report = (await store.report(id))!;
  expect(report.state).toBe("open");
  expect(report.comments[0]?.body).toBe("Fixed");
  expect(report.replay).toEqual(payload.replay);
  expect(brief(report).stack).toContain("src/Profile.tsx:1:1");
  expect(brief(report).regression).toContain('locator("#save").click()');
  expect(await store.list({ query: "Fails", status: "open" })).toHaveLength(1);
});
