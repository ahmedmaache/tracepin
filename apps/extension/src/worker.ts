import { captureMasked } from "./screenshot.js";
import {
  sanitizeTelemetry,
  sanitizeUrl,
  sanitizeText,
} from "@tracepin/pii-masking";
import {
  WINDOW_MS,
  type TimelineEvent,
  type Capture,
} from "@tracepin/capture-core";

type Session = {
  started: number;
  debug: boolean;
  events: TimelineEvent[];
  requests: Map<string, { method: string; start: number; url: string }>;
};
const sessions = new Map<number, Session>();
const command = (tabId: number, method: string, params?: object) =>
  chrome.debugger.sendCommand({ tabId }, method, params);
function push(session: Session, event: TimelineEvent) {
  session.events.push(event);
  const cutoff = Date.now() - WINDOW_MS;
  while (
    session.events.length > 5000 ||
    (session.events[0]?.at ?? Infinity) < cutoff
  )
    session.events.shift();
}
type Remote = { value?: unknown; description?: string; type?: string };
type Params = {
  type?: string;
  timestamp?: number;
  args?: Remote[];
  requestId?: string;
  exceptionDetails?: { text: string; exception?: Remote };
  request?: { url: string; method: string };
  response?: { status: number };
};
chrome.debugger.onEvent.addListener(
  ({ tabId }, method, params: Params = {}) => {
    if (!tabId) return;
    const session = sessions.get(tabId);
    if (!session?.debug) return;
    const at = Date.now();
    const id = params.requestId;
    if (method === "Runtime.consoleAPICalled") {
      if (
        (params.timestamp ?? at) < session.started ||
        params.args?.some((a) => a.type === "object")
      )
        return;
      // The probe owns structured object logging. Do not expand unmasked remote handles.
      const message = (params.args ?? [])
        .map((a) =>
          typeof a.value === "string"
            ? sanitizeText(a.value)
            : JSON.stringify(sanitizeTelemetry(a.value ?? a.type)),
        )
        .join(" ");
      push(session, {
        kind: "console",
        message,
        level: params.type ?? "log",
        at: Math.round(params.timestamp ?? at),
      });
    } else if (method === "Runtime.exceptionThrown") {
      const detail = params.exceptionDetails;
      const message = sanitizeText(
        detail?.exception?.description ?? detail?.text ?? "Unhandled error",
      );
      push(session, { kind: "error", at, message, errorType: "Exception" });
    } else if (id && method === "Network.requestWillBeSent" && params.request) {
      session.requests.set(id, {
        method: params.request.method,
        start: at,
        url: sanitizeUrl(params.request.url),
      });
    } else if (
      id &&
      (method === "Network.responseReceived" ||
        method === "Network.loadingFailed")
    ) {
      const req = session.requests.get(id);
      if (!req) return;
      session.requests.delete(id);
      const status = params.response?.status ?? 0;
      push(session, {
        kind: "network",
        at,
        method: req.method,
        url: req.url,
        message: req.method + " " + req.url,
        status,
        duration: at - req.start,
        ...(status === 0 || status >= 400
          ? { level: "error", errorType: "HTTP " + status }
          : {}),
      });
    }
  },
);
chrome.debugger.onDetach.addListener(({ tabId }) => {
  const session = tabId && sessions.get(tabId);
  if (session) session.debug = false;
});
chrome.tabs.onRemoved.addListener((id) => sessions.delete(id));
async function execute<T>(tabId: number, func: () => T) {
  const [res] = await chrome.scripting.executeScript({
    target: { tabId },
    world: "MAIN",
    func,
  });
  if (!res) throw Error("Page unavailable");
  return res.result as Awaited<T>;
}
async function start(tabId: number) {
  if (sessions.has(tabId)) await stop(tabId);
  const session: Session = {
    started: Date.now(),
    debug: false,
    events: [],
    requests: new Map(),
  };
  sessions.set(tabId, session);
  try {
    await chrome.debugger.attach({ tabId }, "1.3");
    session.debug = true;
    await Promise.all(
      ["Runtime.enable", "Network.enable", "Page.enable"].map((name) =>
        command(tabId, name),
      ),
    );
  } catch {
    if (session.debug) await chrome.debugger.detach({ tabId }).catch(() => {});
    session.debug = false;
  }
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      world: "MAIN",
      files: ["probe.js"],
    });
  } catch {
    await stop(tabId);
    throw Error("This page cannot be recorded");
  }
}
async function stop(tabId: number) {
  if (sessions.get(tabId)?.debug)
    await chrome.debugger.detach({ tabId }).catch(() => {});
  sessions.delete(tabId);
  await execute(tabId, () => {
    window.__tracepin?.stop();
    delete window.__tracepin;
  }).catch(() => {});
}

async function handle({
  action,
  tabId,
  title,
  description,
  project,
}: {
  action: string;
  tabId: number;
  title: string;
  description: string;
  project: string;
}) {
  if (action === "start") await start(tabId);
  if (action === "stop") await stop(tabId);
  const session = sessions.get(tabId);
  if (!session) return { mode: "off" };
  const mode = session.debug ? "debugger" : "reduced";
  if (action === "shot") {
    const at = Date.now();
    const image = await captureMasked(tabId, session.debug);
    push(session, {
      kind: "screenshot",
      at,
      message: "Masked viewport",
      image,
    });
  }
  if (action === "report") {
    const data = await execute(tabId, () => ({
      snapshot: window.__tracepin?.snapshot(),
      url: location.href,
      debugId: document.querySelector<HTMLMetaElement>(
        'meta[name="tracepin-debug-id"]',
      )?.content,
    }));
    if (!data.snapshot) throw Error("Page changed. Start a new recording.");
    const { replay, events, context } = data.snapshot;
    for (const e of session.events) {
      if (e.at < Date.now() - WINDOW_MS) continue;
      if (
        !events.some(
          (p) =>
            p.kind === e.kind &&
            p.message === e.message &&
            Math.abs(p.at - e.at) < 250,
        )
      )
        events.push(e);
    }
    const report: Capture = {
      project,
      mode,
      title: sanitizeText(title),
      description: sanitizeText(description),
      context,
      url: sanitizeUrl(data.url),
      replay,
      events: events.sort((a, b) => a.at - b.at),
    };
    if (
      data.debugId &&
      /^[\w.-]{1,80}$/.test(data.debugId) &&
      sanitizeText(data.debugId) === data.debugId
    )
      report.debugId = data.debugId;
    return { mode, report };
  }
  return { mode };
}
chrome.runtime.onMessage.addListener((request, sender, reply) => {
  if (
    sender.id !== chrome.runtime.id ||
    !sender.url?.startsWith(chrome.runtime.getURL(""))
  )
    return;
  handle(request)
    .then(reply)
    .catch((e) => reply({ error: e.message }));
  return true;
});
