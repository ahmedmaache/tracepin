import { afterEach, expect, it, vi } from "vitest";
import { createApp } from "./src/app.js";
import type { Store } from "./src/storage.js";

const report = vi.fn(async () => ({
  title: "Broken for person@example.com",
  description: "private",
  context: { viewport: { width: 800, height: 600 }, parentHTML: "private" },
  events: [
    {
      kind: "error",
      message: "Error for person@example.com",
      stack: "private",
    },
    { kind: "network", message: "private", status: 500 },
  ],
  replay: ["private"],
}));
const app = createApp({ report } as unknown as Store, {
  key: "owner-key",
  readonlyKey: "reader",
  secret: "test",
  baseUrl: "http://localhost",
  origins: [],
  projects: ["demo"],
});
const send = (key = "owner-key") =>
  app.request("/reports/id/gemini", {
    method: "POST",
    headers: { Authorization: "Bearer " + key },
  });
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
it("requires write credentials and explicit Gemini configuration", async () => {
  vi.stubEnv("GEMINI_API_KEY", "");
  expect((await send("reader")).status).toBe(401);
  expect((await send()).status).toBe(503);
  expect(report).not.toHaveBeenCalled();
});
it("sends a limited masked summary to Gemini and filters thoughts", async () => {
  vi.stubEnv("GEMINI_API_KEY", "test-secret");
  const mock = vi.fn(async (_url: string, _options: RequestInit) =>
    Response.json({
      candidates: [
        {
          content: {
            parts: [{ thought: true, text: "private" }, { text: "Try saving" }],
          },
        },
      ],
    }),
  );
  vi.stubGlobal("fetch", mock);
  expect(await (await send()).json()).toEqual({ analysis: "Try saving" });
  const [url, opts] = mock.mock.calls[0]!;
  expect(url).toMatch(/^https:\/\/generativelanguage\.googleapis\.com\//);
  expect(url + opts.body).not.toMatch(/private|person@example|test-secret/);
  expect(opts.headers).toMatchObject({ "x-goog-api-key": "test-secret" });
  expect(opts.body).toContain("500");
  expect(JSON.parse(String(opts.body))).toMatchObject({
    generationConfig: { maxOutputTokens: 2048 },
  });
});
it("does not expose provider errors", async () => {
  vi.stubEnv("GEMINI_API_KEY", "test-secret");
  vi.stubGlobal("fetch", async () => new Response("private", { status: 429 }));
  const r = await send();
  expect(r.status).toBe(502);
  expect(await r.text()).not.toContain("private");
});
