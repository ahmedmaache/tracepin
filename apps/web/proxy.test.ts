import { afterEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { Readable } from "node:stream";
import type { NextApiRequest, NextApiResponse } from "next";
import reportsProxy from "./src/pages/api/[...path].ts";
import guestProxy from "./src/pages/api/guest/[...parts].ts";

const originalFetch = globalThis.fetch;
const originalEnv = { ...process.env };

afterEach(() => {
  globalThis.fetch = originalFetch;
  process.env = { ...originalEnv };
});

function createMockRes() {
  const headers = new Map<string, string>();
  const state = { statusCode: 200, body: "" };
  const res = {
    setHeader(name: string, value: string) {
      headers.set(name.toLowerCase(), String(value));
      return res;
    },
    status(code: number) {
      state.statusCode = code;
      return res;
    },
    send(body: string) {
      state.body = body;
      return res;
    },
    end(body = "") {
      state.body = body;
      return res;
    },
  };
  return { res: res as unknown as NextApiResponse, state, headers };
}

describe("Next.js API proxies", () => {
  it("forwards query parameters on GET /api/reports", async () => {
    process.env.API_BASE_URL = "http://127.0.0.1:3100";
    process.env.API_KEY = "test-api-key";
    process.env.DASHBOARD_PASSWORD = "";

    let requestedUrl = "";
    globalThis.fetch = (async (input: string | URL | Request) => {
      requestedUrl = String(input);
      return new Response(
        JSON.stringify([{ id: "TP-120", state: "resolved" }]),
        {
          status: 200,
          headers: { "Content-Type": "application/json" },
        },
      );
    }) as typeof fetch;

    const req = {
      method: "GET",
      url: "/api/reports?status=resolved&project=demo",
      query: { path: ["reports"], status: "resolved", project: "demo" },
      headers: {},
    } as unknown as NextApiRequest;
    const { res, state } = createMockRes();

    await reportsProxy(req, res);

    assert.equal(state.statusCode, 200);
    assert.equal(
      requestedUrl,
      "http://127.0.0.1:3100/reports?status=resolved&project=demo",
    );
    assert.deepEqual(JSON.parse(state.body), [
      { id: "TP-120", state: "resolved" },
    ]);
  });

  it("allows same-origin proxy host fallback when Sec-Fetch-Site is absent and rejects cross-site origins", async () => {
    process.env.API_BASE_URL = "http://127.0.0.1:3100";
    process.env.ALLOWED_ORIGINS = "http://127.0.0.1:3000";

    let forwardedOrigin: string | undefined;
    globalThis.fetch = (async (
      _input: string | URL | Request,
      init?: RequestInit,
    ) => {
      forwardedOrigin = (init?.headers as Record<string, string>)?.Origin;
      return new Response(JSON.stringify({ token: "ok" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }) as typeof fetch;

    const sameHostReq = Object.assign(
      Readable.from([Buffer.from('{"project":"demo"}')]),
      {
        method: "POST",
        query: { parts: ["v1", "token"] },
        headers: {
          origin: "https://preview.example.run.app",
          "x-forwarded-host": "preview.example.run.app",
        },
      },
    ) as unknown as NextApiRequest;
    const sameRes = createMockRes();
    await guestProxy(sameHostReq, sameRes.res);
    assert.equal(sameRes.state.statusCode, 200);
    assert.equal(forwardedOrigin, undefined);

    const crossSiteReq = Object.assign(
      Readable.from([Buffer.from('{"project":"demo"}')]),
      {
        method: "POST",
        query: { parts: ["v1", "token"] },
        headers: {
          origin: "https://evil.example",
          "sec-fetch-site": "cross-site",
          "x-forwarded-host": "preview.example.run.app",
        },
      },
    ) as unknown as NextApiRequest;
    const crossRes = createMockRes();
    await guestProxy(crossSiteReq, crossRes.res);
    assert.equal(crossRes.state.statusCode, 403);
  });
});
