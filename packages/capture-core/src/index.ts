import { sanitizeText, sanitizeUrl } from "@tracepin/pii-masking";
import type { eventWithTime } from "rrweb";
export type ReplayEvent = eventWithTime;
export type TimelineEvent = {
  at: number;
  kind: "console" | "error" | "network" | "screenshot" | "rage" | "action";
  message: string;
  level?: string;
  selector?: string;
  method?: string;
  status?: number;
  url?: string;
  duration?: number;
  stack?: string;
  errorType?: string;
  image?: string;
  detail?: unknown;
};
export interface Capture {
  project: string;
  title: string;
  description: string;
  mode: string;
  url: string;
  context: ElementContext;
  events: TimelineEvent[];
  replay: ReplayEvent[];
  debugId?: string;
}
export type ElementContext = {
  selector: string;
  styles: Record<string, string>;
  parentHTML: string;
  viewport: { width: number; height: number; breakpoint: string };
  component: string | null;
  x: number;
  y: number;
};
export type State = "open" | "in_progress" | "resolved";
export interface Report extends Capture {
  id: string;
  state: State;
  createdAt: number;
  updatedAt: number;
  count: number;
  fingerprint: string;
  route: string;
  errorType: string;
  comments: { body: string; at: number }[];
  pullRequests: string[];
}
export const WINDOW_MS = 120_000;
export const wallClock = (stamp: number) =>
  stamp < 1e12 ? Math.round(performance.timeOrigin + stamp) : Math.round(stamp);
export function isFailure(event: TimelineEvent) {
  return (
    event.kind === "error" ||
    event.level === "error" ||
    event.kind === "rage" ||
    (event.status ?? 0) >= 400
  );
}
export function selectorFor(el: Element): string {
  const path: string[] = [];
  for (let node: Element | null = el; node; node = node.parentElement) {
    if (node.id) {
      path.unshift("#" + CSS.escape(node.id));
      break;
    }
    const test = node.getAttribute("data-testid");
    if (test) {
      path.unshift('[data-testid="' + CSS.escape(test) + '"]');
      break;
    }
    let nth = 1;
    for (
      let sib = node.previousElementSibling;
      sib;
      sib = sib.previousElementSibling
    )
      if (sib.localName === node.localName) nth++;
    path.unshift(node.localName + ":nth-of-type(" + nth + ")");
  }
  return sanitizeText(path.join(" > "));
}

type Owner = {
  type?: { displayName?: string; name?: string; __name?: string };
  return?: Owner;
  parent?: Owner;
};
function component(el: Element) {
  for (let node: Element | null = el; node; node = node.parentElement) {
    const keys = Object.getOwnPropertyNames(node);
    const key = keys.find(
      (k) =>
        k.startsWith("__reactFiber$") ||
        k.startsWith("__reactInternalInstance$") ||
        k === "__vueParentComponent" ||
        k === "__svelte_meta",
    );
    if (!key) continue;
    const owner = Reflect.get(node, key);
    if (key === "__svelte_meta")
      return "Svelte · " + sanitizeText(owner?.loc?.file ?? node.localName);
    for (
      let item: Owner | undefined = owner;
      item;
      item = item.return ?? item.parent
    ) {
      const name =
        item.type?.displayName ?? item.type?.name ?? item.type?.__name;
      if (name)
        return (
          (key.startsWith("__vue") ? "Vue" : "React") +
          " · " +
          sanitizeText(name)
        );
    }
  }
  return null;
}

// Reconstruct only structural markup. Never read input values, private text or arbitrary attributes.
function snippet(el: Element, depth = 0): string {
  if (
    el.closest(".rr-block,.rr-mask,[data-private],[data-pii],[contenteditable]")
  )
    return "[REDACTED]";
  const shell = document.createElement("div");
  for (const key of [
    "id",
    "class",
    "role",
    "type",
    "data-testid",
    "disabled",
    "required",
    "aria-invalid",
  ]) {
    const v = el.getAttribute(key);
    if (v != null) shell.setAttribute(key, sanitizeText(v));
  }
  const open = shell.outerHTML.slice(0, -6).replace("<div", "<" + el.localName);
  const inside =
    depth < 1
      ? Array.from(el.children)
          .slice(0, 12)
          .map((child) => snippet(child, depth + 1))
          .join("")
      : "…";
  return open + inside + "</" + el.localName + ">";
}
export function contextFor(el: Element, x = 0, y = 0): ElementContext {
  const computed = getComputedStyle(el);
  const styles = Object.fromEntries(
    [
      "display",
      "position",
      "width",
      "height",
      "color",
      "background-color",
      "font-size",
      "font-weight",
      "font-family",
      "line-height",
      "padding",
      "margin",
      "border-radius",
      "z-index",
      "opacity",
      "pointer-events",
    ].map((k) => [k, sanitizeText(computed.getPropertyValue(k))]),
  );
  return {
    selector: selectorFor(el),
    styles,
    parentHTML: snippet(el.parentElement ?? el).slice(0, 1800),
    component: component(el),
    x,
    y,
    viewport: {
      width: innerWidth,
      height: innerHeight,
      breakpoint:
        innerWidth < 640 ? "mobile" : innerWidth < 1024 ? "tablet" : "desktop",
    },
  };
}

export function createCapture(
  project: string,
  title: string,
  description: string,
  context: ElementContext,
  mode: string,
  buffer: Pick<Capture, "events" | "replay">,
): Capture {
  return {
    project,
    title: sanitizeText(title),
    description: sanitizeText(description),
    url: sanitizeUrl(location.href),
    context,
    mode,
    ...buffer,
  };
}

export async function submit(api: string, capture: Capture) {
  const auth = await fetch(api + "/v1/token", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ project: capture.project }),
  });
  if (!auth.ok) throw new Error("Project or origin rejected");
  const { token } = await auth.json();
  const body = await new Response(
    new Blob([JSON.stringify(capture)])
      .stream()
      .pipeThrough(new CompressionStream("gzip")),
  ).blob();
  const response = await fetch(api + "/v1/ingest", {
    method: "POST",
    body,
    headers: {
      Authorization: "Bearer " + token,
      "content-type": "application/gzip",
    },
  });
  if (!response.ok) throw new Error("Upload failed (" + response.status + ")");
  return (await response.json()) as { id: string };
}
