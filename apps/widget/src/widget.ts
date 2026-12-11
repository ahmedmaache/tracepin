import {
  contextFor,
  createCapture,
  submit,
  type ElementContext,
} from "@tracepin/capture-core";
import type { startCapture } from "@tracepin/capture-core/recorder";
declare global {
  interface Window {
    tracepinRecorder?: ReturnType<typeof startCapture>;
  }
}
const script = document.currentScript as HTMLScriptElement;
const api = script.dataset.api ?? new URL(script.src).origin;
const project = script.dataset.project ?? "demo";
function mount() {
  if (script.dataset.record !== "false") {
    const recorder = document.createElement("script");
    recorder.src = new URL("./recorder.js", script.src).href;
    document.head.append(recorder);
  }
  const host = document.createElement("div");
  host.setAttribute("data-tracepin", "");
  host.className = "rr-block";
  const shadow = host.attachShadow({ mode: "open" });
  shadow.innerHTML =
    '<style>:host{all:initial;position:fixed;z-index:2147483646;bottom:20px;right:20px;font:14px system-ui;color:#182335}form{background:white;border-radius:16px;padding:18px;width:265px;box-shadow:0 5px 35px #12213c30;border:1px solid #dde2ed;margin-bottom:12px}input,textarea{font:inherit;width:100%;box-sizing:border-box;border:1px solid #c4c9d1;border-radius:6px;margin:8px 0;padding:9px}button{cursor:pointer;background:#5146de;border:0;border-radius:24px;font:600 14px system-ui;color:white;padding:12px 18px}#toggle{float:right;box-shadow:0 2px 12px #12184230}small{display:block;padding:6px 0;color:#52627b;overflow-wrap:anywhere}i{position:fixed;pointer-events:none;background:#5945ff17;outline:2px solid #5945ff;display:none}</style><i></i><form hidden><strong>Report an issue</strong><small></small><input required maxlength="150" placeholder="What went wrong?" aria-label="Title"><textarea rows="3" placeholder="What did you expect?" aria-label="Description"></textarea><button>Send feedback</button></form><button id="toggle">＋ Feedback</button>';
  document.body.append(host);
  const toggle = shadow.querySelector("#toggle") as HTMLButtonElement,
    form = shadow.querySelector("form")!,
    pin = shadow.querySelector("i")!,
    label = shadow.querySelector("small")!;
  let picking = false;
  let context: ElementContext;
  function reset() {
    picking = false;
    form.hidden = true;
    pin.style.display = "none";
    toggle.textContent = "＋ Feedback";
  }
  toggle.onclick = () => {
    if (picking || !form.hidden) {
      reset();
      return;
    }
    picking = true;
    toggle.textContent = "Select an element · Cancel";
  };
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") reset();
  });
  document.addEventListener(
    "pointermove",
    (e) => {
      if (!picking || e.target === host || !(e.target instanceof Element))
        return;
      const r = e.target.getBoundingClientRect();
      Object.assign(pin.style, {
        display: "block",
        left: r.left + "px",
        top: r.top + "px",
        width: r.width + "px",
        height: r.height + "px",
      });
    },
    true,
  );
  document.addEventListener(
    "click",
    (e) => {
      if (!picking || e.target === host || !(e.target instanceof Element))
        return;
      e.preventDefault();
      e.stopImmediatePropagation();
      context = contextFor(e.target, e.clientX, e.clientY);
      picking = false;
      form.hidden = false;
      toggle.textContent = "Cancel";
      label.textContent = context.selector;
      form.querySelector("input")!.focus();
    },
    true,
  );
  form.onsubmit = async (e) => {
    e.preventDefault();
    const button = form.querySelector("button")!;
    button.disabled = true;
    try {
      const { events = [], replay = [] } =
        window.tracepinRecorder?.snapshot() ?? {};
      const report = createCapture(
        project,
        form.querySelector("input")!.value,
        form.querySelector("textarea")!.value,
        context,
        "widget",
        { events, replay },
      );
      if (script.dataset.debugId) report.debugId = script.dataset.debugId;
      const result = await submit(api, report);
      window.dispatchEvent(
        new CustomEvent("tracepin:submitted", { detail: result.id }),
      );
      form.reset();
      reset();
      toggle.textContent = "✓ Feedback sent";
    } catch {
      label.textContent = "Could not send feedback. Try again.";
    } finally {
      button.disabled = false;
    }
  };
}
if (document.body) mount();
else window.addEventListener("DOMContentLoaded", mount, { once: true });
