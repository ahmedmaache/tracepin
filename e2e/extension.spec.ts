import {
  test,
  expect,
  chromium,
  type APIRequestContext,
} from "@playwright/test";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { Capture } from "../packages/capture-core/src/index.js";
const api = "http://127.0.0.1:3210";
const fixture = "http://127.0.0.1:3215/";
const extension = resolve("apps/extension/dist");
const executable = process.env.EXTENSION_CHROMIUM_PATH ?? "";
async function rpc(
  request: APIRequestContext,
  method: string,
  params: object,
  key = "local-e2e-write",
  endpoint = "/mcp",
) {
  const response = await request.post(api + endpoint, {
    headers: {
      Authorization: "Bearer " + key,
      Accept: "application/json, text/event-stream",
    },
    data: { jsonrpc: "2.0", id: 1, method, params },
  });
  expect(response.status()).toBe(200);
  return response.json();
}
for (const reduced of [false, true]) {
  test(
    reduced
      ? "denied debugger falls back to the bundled probe"
      : "MV3 capture, timeline, offline export, signed upload and MCP",
    async ({ request }, testInfo) => {
      const context = await chromium.launchPersistentContext("", {
        headless: true,
        ...(existsSync(executable)
          ? { executablePath: executable }
          : { channel: "chromium" }),
        args: [
          "--disable-extensions-except=" + extension,
          "--load-extension=" + extension,
        ],
        acceptDownloads: true,
      });
      try {
        const sw =
          context.serviceWorkers()[0] ??
          (await context.waitForEvent("serviceworker", { timeout: 8000 }));
        const ext = new URL(sw.url()).host;
        const page = context.pages()[0]!;
        await page.goto(fixture + "?filter=queryPrivate");
        const tab = await sw.evaluate(
          async () => (await chrome.tabs.query({ active: true }))[0]!.id,
        );
        if (reduced)
          await sw.evaluate(() => {
            chrome.debugger.attach = async () => {
              throw Error("Debugger unavailable");
            };
          });
        const popup = await context.newPage();
        await popup.goto(
          "chrome-extension://" + ext + "/popup.html?tab=" + tab,
        );
        await popup.locator("#start").click();
        await expect(popup.locator("#status")).toContainText(
          reduced ? "Reduced mode" : "Debugger",
        );
        await page.bringToFront();
        await page.fill("#password", "passwordPrivate");
        await page.click("#save");
        await expect(page.locator("output")).toHaveText("Submitted");
        await page.waitForTimeout(1200);
        await popup.locator("#shot").click();
        await expect(popup.locator("#message")).toHaveText(
          "Screenshot captured",
        );
        const capture: Capture = await popup.evaluate(
          async (tabId) =>
            (
              await chrome.runtime.sendMessage({
                action: "report",
                title: "Save failure",
                project: "demo",
                description: "",
                tabId,
              })
            ).report,
          tab,
        );
        const log = capture.events.find(
          (e) => e.kind === "console" && e.message.includes("Saving"),
        );
        const network = capture.events.find(
          (e) => e.kind === "network" && e.url?.endsWith("/graphql"),
        );
        const shot = capture.events.find((e) => e.kind === "screenshot");
        expect(capture.events.some((e) => e.errorType === "GraphQL")).toBe(
          true,
        );
        expect(capture.events.some((e) => e.status === 404)).toBe(true);
        expect(capture.events.some((e) => e.method === "SSE message")).toBe(
          true,
        );
        expect(capture.events.some((e) => e.method === "WS message")).toBe(
          true,
        );
        expect(network?.status).toBe(200);
        expect(shot?.image?.startsWith("data:image/png;base64,")).toBe(true);
        const start = capture.replay[0]!.timestamp;
        expect(log!.at).toBeGreaterThanOrEqual(start);
        expect(network!.at).toBeGreaterThanOrEqual(log!.at);
        expect(shot!.at).toBeGreaterThanOrEqual(network!.at);
        expect(shot!.at - start).toBeLessThan(10000);
        expect(shot!.at).toBeLessThanOrEqual(capture.replay.at(-1)!.timestamp);
        expect(capture.context.selector).toBe("#save");
        expect(JSON.stringify(capture)).not.toMatch(
          /Private|guest@example|user@example|127\.0\.0\.1/,
        );
        expect(JSON.stringify(capture.replay)).toContain("********");
        if (reduced) return;
        await popup.locator("#title").fill("Save failure");
        await popup.locator("#export").click();
        await expect(popup.locator("#message")).toHaveText("Exported");
        await expect
          .poll(() =>
            sw.evaluate(
              async () => (await chrome.downloads.search({}))[0]?.state,
            ),
          )
          .toBe("complete");
        const download = await sw.evaluate(
          async () => (await chrome.downloads.search({}))[0]!.filename,
        );
        const fs = await import("node:fs/promises");
        const local = testInfo.outputPath("replay.html");
        await fs.mkdir(testInfo.outputDir, { recursive: true });
        await fs.copyFile(download, local);
        const viewer = await context.newPage();
        viewer.on("pageerror", (e) => console.log("Offline viewer", e.message));
        await viewer.route(/^https?:/, (route) => route.abort());
        await viewer.goto(pathToFileURL(local).href);
        const manifest = JSON.parse(
          (await viewer.locator("#ai-manifest").textContent())!,
        );
        expect(manifest.counts.screenshot).toBe(1);
        expect(manifest.failures.length).toBeGreaterThan(0);
        await viewer.getByText("Play replay").click();
        const frame = viewer.frameLocator("iframe");
        await expect(frame.locator("output")).toHaveText("Submitted");
        expect(await frame.locator("#password").inputValue()).toMatch(/^\*+$/);
        await popup.locator("summary").click();
        await popup.locator("#api").fill(api);
        await popup.locator("#send").click();
        await expect(popup.locator("#message")).toContainText("Sent TP-");
        const id = (await popup.locator("#message").innerText()).split(" ")[1];
        expect((await request.post(api + "/mcp")).status()).toBe(401);
        const init = await rpc(request, "initialize", {
          protocolVersion: "2025-06-18",
          capabilities: {},
          clientInfo: { name: "Tracepin test", version: "1" },
        });
        expect(init.result.serverInfo.name).toBe("tracepin");
        const readOnly = await rpc(
          request,
          "tools/list",
          {},
          "local-e2e-write",
          "/mcp/readonly",
        );
        expect(readOnly.result.tools).toHaveLength(3);
        const call = (name: string, args: object, key?: string) =>
          rpc(request, "tools/call", { name, arguments: args }, key);
        const brief = JSON.parse(
          (await call("fetch_bug_telemetry", { issue_id: id })).result
            .content[0].text,
        );
        expect(brief.selector).toBe("#save");
        expect(brief.regression).toContain("click()");
        expect(brief.har.log.entries.length).toBeGreaterThan(0);
        const denied = await call(
          "update_issue_status",
          { id, state: "resolved" },
          "local-e2e-read",
        );
        expect(denied.error || denied.result?.isError).toBeTruthy();
        for (const state of ["in_progress", "resolved"]) {
          const result = await call("update_issue_status", { id, state });
          expect(JSON.parse(result.result.content[0].text).state).toBe(state);
        }
        await call("post_comment", { id, body: "Verified" });
        await call("link_pull_request", {
          id,
          pr_url: "https://example.org/pull/12",
        });
        const updated = JSON.parse(
          (await call("fetch_bug_telemetry", { issue_id: id })).result
            .content[0].text,
        );
        expect(updated.status).toBe("resolved");
        expect(updated.comments[0].body).toBe("Verified");
        expect(updated.pullRequests).toHaveLength(1);
        await popup.locator("#stop").click();
        await expect(popup.locator("#status")).toHaveText("Ready");
      } finally {
        await context.close();
      }
    },
  );
}
