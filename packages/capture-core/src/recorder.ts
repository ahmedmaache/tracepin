import { record } from "rrweb";
import {
  maskedRecorderOptions,
  sanitizeHeaders,
  sanitizeTelemetry,
  sanitizeText,
  sanitizeUrl,
} from "@tracepin/pii-masking";
import { InstantReplay } from "./buffer.js";
import {
  contextFor,
  selectorFor,
  wallClock,
  type TimelineEvent,
} from "./index.js";
export { InstantReplay } from "./buffer.js";

const stringify = (v: unknown) =>
  typeof v === "string"
    ? sanitizeText(v)
    : (JSON.stringify(sanitizeTelemetry(v)) ?? "undefined");
export function startCapture() {
  const ring = new InstantReplay();
  let lastSnapshot = Date.now();
  const stopRecord = record({
    ...maskedRecorderOptions((e) => {
      if (e.type === 2) lastSnapshot = e.timestamp;
      ring.record(e);
    }),
    sampling: { mousemove: 50, scroll: 150, input: "last" },
    checkoutEveryNms: 15_000,
  });
  const abort = new AbortController();
  const { signal } = abort;
  let lastReportedError = 0;
  const add = (e: TimelineEvent) => {
    if (signal.aborted) return;
    if (e.kind === "error" || (e.kind === "console" && e.level === "error"))
      lastReportedError = e.at;
    ring.add(e);
  };
  const undo: (() => void)[] = [];
  for (const level of ["log", "warn", "error", "info", "debug"] as const) {
    const original = console[level];
    const wrapped = (...args: unknown[]) => {
      original.apply(console, args);
      add({
        kind: "console",
        at: Date.now(),
        level,
        message: args.map(stringify).join(" ").slice(0, 4096),
      });
    };
    console[level] = wrapped;
    undo.push(() => {
      if (console[level] === wrapped) console[level] = original;
    });
  }
  function exception(v: unknown, tag: string) {
    const err = sanitizeTelemetry(v) as {
      message?: string;
      stack?: string;
      name?: string;
    } | null;
    add({
      at: Date.now(),
      kind: "error",
      message: err?.message ?? stringify(v),
      errorType: err?.name ?? tag,
      ...(err?.stack ? { stack: err.stack } : {}),
    });
  }
  window.addEventListener(
    "error",
    (e) => exception(e.error ?? e.message, "Error"),
    { signal },
  );
  window.addEventListener(
    "unhandledrejection",
    (e) => exception(e.reason, "Unhandled rejection"),
    { signal },
  );
  function network(
    method: string,
    rawUrl: string,
    start: number,
    status: number,
    headers?: object,
  ) {
    let url: string;
    try {
      url = sanitizeUrl(new URL(rawUrl, document.baseURI).href);
    } catch {
      url = sanitizeUrl(rawUrl);
    }
    method = sanitizeText(method);
    const at = Date.now();
    add({
      kind: "network",
      at,
      method,
      status,
      url,
      duration: at - start,
      message: method + " " + url,
      detail: headers ? sanitizeHeaders(headers) : {},
      ...(status >= 400 || status === 0
        ? { level: "error", errorType: "HTTP " + status }
        : {}),
    });
    if (status >= 400)
      setTimeout(() => {
        if (!signal.aborted && lastReportedError < at) {
          add({
            kind: "error",
            at: Date.now(),
            url,
            errorType: "Possible silent failure",
            message:
              "HTTP " +
              status +
              " without a console error or exception in the next second",
          });
        }
      }, 1000);
  }
  function inspectJson(value: unknown, url: string) {
    if (
      value &&
      typeof value === "object" &&
      "errors" in value &&
      Array.isArray(value.errors) &&
      value.errors.length
    ) {
      add({
        kind: "error",
        at: Date.now(),
        errorType: "GraphQL",
        message: "GraphQL returned errors with HTTP 200",
        url: sanitizeUrl(url),
        detail: sanitizeTelemetry(value.errors),
      });
    }
  }
  const originalFetch = window.fetch;
  const patchedFetch: typeof fetch = async (input, init) => {
    const method =
      init?.method ?? (input instanceof Request ? input.method : "GET");
    const url = input instanceof Request ? input.url : String(input);
    const start = Date.now();
    let response: Response;
    try {
      response = await originalFetch.call(window, input, init);
    } catch (error) {
      network(method, url, start, 0);
      throw error;
    }
    network(method, url, start, response.status, response.headers);
    if (
      response.status === 200 &&
      response.headers.get("content-type")?.includes("json") &&
      Number(response.headers.get("content-length") ?? 0) < 1_000_000
    ) {
      try {
        void response
          .clone()
          .json()
          .then((value) => inspectJson(value, url))
          .catch(() => {});
      } catch {
        /* streamed or opaque response */
      }
    }
    return response;
  };
  window.fetch = patchedFetch;
  undo.push(() => {
    if (window.fetch === patchedFetch) window.fetch = originalFetch;
  });
  const xhr = XMLHttpRequest.prototype;
  const open = xhr.open,
    send = xhr.send;
  const requests = new WeakMap<
    XMLHttpRequest,
    { method: string; url: string }
  >();
  const patchedOpen = function (
    this: XMLHttpRequest,
    ...args: Parameters<typeof open>
  ) {
    requests.set(this, { method: args[0], url: String(args[1]) });
    return open.apply(this, args);
  };
  const patchedSend = function (
    this: XMLHttpRequest,
    ...args: Parameters<typeof send>
  ) {
    const info = requests.get(this),
      start = Date.now();
    if (info)
      this.addEventListener(
        "loadend",
        () => {
          network(info.method, info.url, start, this.status);
          if (this.status === 200) {
            try {
              inspectJson(
                this.responseType === "json"
                  ? this.response
                  : JSON.parse(this.responseText),
                info.url,
              );
            } catch {
              /* non-JSON */
            }
          }
        },
        { once: true, signal },
      );
    return send.apply(this, args);
  };
  xhr.open = patchedOpen as typeof open;
  xhr.send = patchedSend;
  undo.push(() => {
    if (xhr.open === patchedOpen) xhr.open = open;
    if (xhr.send === patchedSend) xhr.send = send;
  });
  function watch<T extends typeof WebSocket | typeof EventSource>(
    original: T,
    method: string,
  ): T {
    return new Proxy(original, {
      construct(target, args, newTarget) {
        const stream = Reflect.construct(target, args, newTarget) as
          WebSocket | EventSource;
        for (const name of ["open", "error", "message", "close"]) {
          stream.addEventListener(
            name,
            () =>
              network(
                method + " " + name,
                stream.url,
                Date.now(),
                name === "error" ? 0 : method === "WS" ? 101 : 200,
              ),
            { signal },
          );
        }
        return stream;
      },
    });
  }
  const ws = window.WebSocket,
    sse = window.EventSource;
  const w = watch(ws, "WS"),
    s = watch(sse, "SSE");
  window.WebSocket = w;
  window.EventSource = s;
  undo.push(() => {
    if (window.WebSocket === w) window.WebSocket = ws;
    if (window.EventSource === s) window.EventSource = sse;
  });
  let last = "",
    clicks: number[] = [];
  let context = contextFor(document.body);
  document.addEventListener(
    "click",
    (event) => {
      const el = event.target;
      if (!(el instanceof Element) || el.closest(".rr-block,[data-tracepin]"))
        return;
      context = contextFor(el, event.clientX, event.clientY);
      const at = wallClock(event.timeStamp),
        selector = context.selector;
      clicks = last === selector ? clicks.filter((t) => at - t < 900) : [];
      last = selector;
      clicks.push(at);
      add({ kind: "action", at, selector, message: "Click " + selector });
      if (clicks.length === 3)
        add({
          kind: "rage",
          at,
          selector,
          message: "Repeated clicks on " + selector,
          errorType: "Rage click",
        });
    },
    { signal, capture: true },
  );
  document.addEventListener(
    "change",
    (e) => {
      if (
        e.target instanceof Element &&
        !e.target.closest(".rr-block,[data-tracepin]")
      ) {
        const selector = selectorFor(e.target);
        add({
          kind: "action",
          at: Date.now(),
          selector,
          message: "Change " + selector,
        });
      }
    },
    { signal },
  );
  const busy = new Map<Element, number>();
  const timer = setInterval(() => {
    if (stopRecord && Date.now() - lastSnapshot >= 15_000)
      record.takeFullSnapshot(true);
    const pending = new Set(
      document.querySelectorAll(
        '[aria-busy="true"],[role=progressbar],.loading',
      ),
    );
    for (const el of busy.keys()) if (!pending.has(el)) busy.delete(el);
    for (const el of pending) {
      const start = busy.get(el) ?? Date.now();
      busy.set(el, start);
      if (Date.now() - start > 10_000) {
        busy.set(el, Infinity);
        add({
          kind: "error",
          at: Date.now(),
          errorType: "Stalled loading",
          selector: selectorFor(el),
          message: "Loading indicator visible for over 10 seconds",
        });
      }
    }
  }, 1000);
  return {
    snapshot: () => {
      if (stopRecord && !signal.aborted) record.addCustomEvent("snapshot", {});
      return { ...ring.snapshot(), context };
    },
    stop: () => {
      abort.abort();
      stopRecord?.();
      clearInterval(timer);
      undo.forEach((fn) => fn());
    },
  };
}
