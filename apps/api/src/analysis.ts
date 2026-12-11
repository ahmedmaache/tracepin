import { createHash } from "node:crypto";
import {
  TraceMap,
  originalPositionFor,
  type EncodedSourceMap,
} from "@jridgewell/trace-mapping";
import {
  isFailure,
  type Report,
  type Capture,
  type TimelineEvent,
} from "@tracepin/capture-core";
export function symbolicate(events: TimelineEvent[], raw: EncodedSourceMap) {
  const map = new TraceMap(raw);
  for (const e of events)
    if (e.stack)
      e.stack = e.stack.replace(
        /([^\s()]+):(\d+):(\d+)/g,
        (match, file, line, col) => {
          if (raw.file && !file.endsWith(raw.file)) return match;
          const pos = originalPositionFor(map, {
            line: Number(line),
            column: Math.max(0, Number(col) - 1),
          });
          return pos.source
            ? pos.source + ":" + pos.line + ":" + (pos.column + 1)
            : match;
        },
      );
}
export function fingerprint(c: Omit<Capture, "replay">) {
  const route = new URL(c.url).pathname;
  const error = c.events.find((e) => e.stack) ?? c.events.find(isFailure);
  const errorType = error?.errorType ?? error?.level ?? "Visual";
  const stack = error?.stack
    ?.split("\n")
    .slice(1, 6)
    .join("\n")
    .replace(/:\d+:\d+/g, "")
    .replace(/\.[0-9a-f]{8,}\./gi, ".")
    .trim();
  const signature =
    stack || [c.context.selector, error?.message ?? c.title].join("|");
  const fingerprint = createHash("sha256")
    .update(JSON.stringify([route, errorType, signature]))
    .digest("hex");
  return { route, errorType, fingerprint };
}

function actions(c: Report) {
  const observed = c.events.filter((e) => e.kind === "action" && e.selector);
  if (observed.length) return observed.slice(-20);
  // Derive selectors from rrweb's node ids when a client only has a replay.
  const selectors = new Map<number, string>();
  type NodeShape = {
    id: number;
    attributes?: Record<string, unknown>;
    childNodes?: NodeShape[];
  };
  function scan(n: NodeShape) {
    const id = n.attributes?.id;
    if (id) selectors.set(n.id, "[id=" + JSON.stringify(id) + "]");
    n.childNodes?.forEach(scan);
  }
  const result: TimelineEvent[] = [];
  for (const e of c.replay) {
    if (e.type === 2) scan(e.data.node);
    if (e.type !== 3) continue;
    const d = e.data;
    if (d.source === 0) for (const a of d.adds) scan(a.node);
    if ((d.source === 2 && d.type === 2) || d.source === 5) {
      const selector = selectors.get(d.id) ?? c.context.selector;
      result.push({
        at: e.timestamp,
        selector,
        kind: "action",
        message: (d.source === 5 ? "Change " : "Click ") + selector,
      });
    }
  }
  return result.slice(-20);
}
export function brief(c: Report) {
  const steps = actions(c);
  const failures = c.events.filter(isFailure);
  const request = failures.find((e) => e.kind === "network");
  const assertion = request
    ? "  expect(failures).not.toContain(" + JSON.stringify(request.url) + ");"
    : failures.length
      ? "  expect(failures).toEqual([]);"
      : "  await expect(page.locator(" +
        JSON.stringify(c.context.selector) +
        ")).toBeVisible();";
  const regression = [
    'import { test, expect } from "@playwright/test";',
    "test(" + JSON.stringify(c.title) + ", async ({ page }) => {",
    "  const failures: string[] = [];",
    '  page.on("pageerror", error => failures.push(error.name));',
    '  page.on("console", msg => { if (msg.type() === "error") failures.push(msg.text()); });',
    '  page.on("response", async r => {',
    '    if (r.status() >= 400) failures.push(r.url().split("?")[0]!);',
    '    if (r.status() === 200 && r.headers()["content-type"]?.includes("json") && (await r.json().catch(() => null))?.errors?.length) failures.push("GraphQL");',
    "  });",
    "  await page.setViewportSize(" +
      JSON.stringify({
        width: c.context.viewport.width,
        height: c.context.viewport.height,
      }) +
      ");",
    "  await page.goto(" + JSON.stringify(c.url) + ");",
    ...steps.map(
      (e) =>
        "  await page.locator(" +
        JSON.stringify(e.selector) +
        ")." +
        (e.message.startsWith("Change")
          ? 'fill("TEST_VALUE"); // Replace with fixture data'
          : "click();"),
    ),
    '  await page.waitForLoadState("networkidle");',
    assertion,
    "});",
  ].join("\n");
  const har = {
    log: {
      version: "1.2",
      creator: { name: "Tracepin", version: "0.1" },
      entries: c.events
        .filter((e) => e.kind === "network")
        .map((e) => ({
          startedDateTime: new Date(e.at - (e.duration ?? 0)).toISOString(),
          time: e.duration ?? 0,
          request: {
            method: e.method ?? "GET",
            url: e.url ?? "",
            httpVersion: "",
            headers: [],
            queryString: [],
            cookies: [],
            headersSize: -1,
            bodySize: -1,
          },
          response: {
            status: e.status ?? 0,
            statusText: "",
            httpVersion: "",
            headers: Object.entries(e.detail ?? {}).map(([name, value]) => ({
              name,
              value: String(value),
            })),
            cookies: [],
            content: { size: 0, mimeType: "" },
            redirectURL: "",
            headersSize: -1,
            bodySize: -1,
          },
          timings: { send: 0, wait: e.duration ?? 0, receive: 0 },
          cache: {},
        })),
    },
  };
  return {
    id: c.id,
    title: c.title,
    description: c.description,
    project: c.project,
    status: c.state,
    url: c.url,
    route: c.route,
    errorType: c.errorType,
    occurrences: c.count,
    repro: ["Open " + c.url, ...steps.map((e) => e.message)],
    ...c.context,
    stack: c.events.find((e) => e.stack)?.stack ?? null,
    console: c.events.filter((e) => e.kind === "console"),
    failures,
    har,
    regression,
    comments: c.comments,
    pullRequests: c.pullRequests,
  };
}
