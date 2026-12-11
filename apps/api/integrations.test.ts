import { afterAll, beforeAll, it, expect, vi, afterEach } from "vitest";
import { createServer } from "node:http";
import { createHmac } from "node:crypto";
import { SignJWT, exportJWK, generateKeyPair } from "jose";
import { createApp } from "./src/app.js";
import { openStore, type Store } from "./src/storage.js";
import { seed } from "./src/seed.js";

let store: Store;
const env = {
  secret: "test",
  key: "write",
  readonlyKey: "read",
  baseUrl: "https://api.example.org",
  origins: [],
  projects: ["demo"],
};
beforeAll(async () => {
  store = await openStore({ dir: ":memory:" });
  await seed(store);
}, 30000);
afterAll(async () => store.close());
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
it("requires a signed OAuth access token for the requested resource and honors scopes", async () => {
  const { publicKey, privateKey } = await generateKeyPair("ES256");
  const jwk = await exportJWK(publicKey);
  const issuer = createServer((req, res) =>
    res.end(JSON.stringify({ keys: [{ ...jwk, kid: "a", alg: "ES256" }] })),
  );
  await new Promise<void>((resolve) => issuer.listen(0, "127.0.0.1", resolve));
  try {
    const address = issuer.address();
    if (!address || typeof address === "string") throw Error();
    const url = "http://127.0.0.1:" + address.port;
    vi.stubEnv("OAUTH_ISSUER", url);
    vi.stubEnv("OAUTH_JWKS_URL", url + "/jwks");
    const app = createApp(store, env);
    const metadata = (await (
      await app.request("/.well-known/oauth-protected-resource/mcp")
    ).json()) as any;
    expect(metadata.authorization_servers).toEqual([url]);
    async function list(scope: string, audience = metadata.resource) {
      const token = await new SignJWT({ scope })
        .setProtectedHeader({ kid: "a", alg: "ES256" })
        .setSubject("dev")
        .setIssuer(url)
        .setAudience(audience)
        .setExpirationTime("1m")
        .sign(privateKey);
      return app.request("/mcp", {
        method: "POST",
        headers: {
          Authorization: "Bearer " + token,
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/list",
          params: {},
        }),
      });
    }
    expect(
      (await list("reports:read", "https://other.example.org")).status,
    ).toBe(401);
    expect((await list("reports:write")).status).toBe(401);
    expect(
      ((await (await list("reports:read")).json()) as any).result.tools,
    ).toHaveLength(3);
    expect(
      ((await (await list("reports:read reports:write")).json()) as any).result
        .tools,
    ).toHaveLength(6);
  } finally {
    issuer.close();
  }
});
it.each(["github", "linear", "jira", "slack"])(
  "syncs %s with a mocked provider and accepts authenticated status updates",
  async (provider) => {
    const mocked = vi.fn(async () =>
      Response.json({
        number: 42,
        key: "PROJ-42",
        ts: "42.1",
        data: { issueCreate: { issue: { id: "issue-42" } } },
      }),
    );
    vi.stubGlobal("fetch", mocked);
    for (const name of [
      "GITHUB_TOKEN",
      "LINEAR_TOKEN",
      "LINEAR_TEAM",
      "LINEAR_OPEN",
      "LINEAR_IN_PROGRESS",
      "JIRA_URL",
      "JIRA_EMAIL",
      "JIRA_TOKEN",
      "JIRA_PROJECT",
      "JIRA_OPEN",
      "JIRA_IN_PROGRESS",
      "JIRA_RESOLVED",
      "SLACK_TOKEN",
    ])
      vi.stubEnv(name, "stub");
    vi.stubEnv("GITHUB_REPO", "org/repo");
    vi.stubEnv("LINEAR_RESOLVED", "done");
    vi.stubEnv("SLACK_CHANNEL", "channel");
    vi.stubEnv(provider.toUpperCase() + "_WEBHOOK_SECRET", "wh");
    const app = createApp(store, env);
    const issue =
      "TP-" + (128 - ["github", "linear", "jira", "slack"].indexOf(provider));
    const path = "/reports/" + issue;
    expect(
      (
        await app.request(path + "/sync/" + provider, {
          method: "POST",
          headers: { Authorization: "Bearer write" },
        })
      ).status,
    ).toBe(200);
    expect(mocked).toHaveBeenCalledTimes(1);
    await app.request(path, {
      method: "PATCH",
      headers: { Authorization: "Bearer write" },
      body: JSON.stringify({ state: "in_progress" }),
    });
    expect(mocked).toHaveBeenCalledTimes(2);
    const body = JSON.stringify({
      issue: {
        key: "PROJ-42",
        number: 42,
        fields: { status: { statusCategory: { key: "done" } } },
      },
      repository: { full_name: "org/repo" },
      action: "closed",
      data: { id: "issue-42", stateId: "done" },
      event: { thread_ts: "42.1", channel: "channel", text: "resolved" },
    });
    const sign = (s: string) =>
      createHmac("sha256", "wh").update(s).digest("hex");
    const stamp = String(Math.floor(Date.now() / 1000));
    const headers = {
      "x-hub-signature-256": "sha256=" + sign(body),
      "linear-signature": sign(body),
      "x-tracepin-secret": "wh",
      "x-slack-request-timestamp": stamp,
      "x-slack-signature": "v0=" + sign("v0:" + stamp + ":" + body),
    };
    expect(
      (await app.request("/hooks/" + provider, { method: "POST", body }))
        .status,
    ).toBe(401);
    expect(
      (
        await app.request("/hooks/" + provider, {
          method: "POST",
          headers,
          body,
        })
      ).status,
    ).toBe(200);
    expect((await store.report(issue))!.state).toBe("resolved");
    expect(mocked).toHaveBeenCalledTimes(2);
  },
);
