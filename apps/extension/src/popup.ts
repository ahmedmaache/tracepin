import { submit } from "@tracepin/capture-core";
import { offline } from "./export.js";
const el = (id: string) => document.getElementById(id) as HTMLInputElement;
async function init() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const tabId =
    Number(new URLSearchParams(location.search).get("tab")) || tab?.id;
  for (const key of ["api", "project"]) {
    el(key).value = localStorage.getItem(key) ?? el(key).value;
    el(key).onchange = () => localStorage.setItem(key, el(key).value);
  }
  const request = async (action: string) => {
    const res = await chrome.runtime.sendMessage({
      action,
      tabId,
      title: el("title").value || "Untitled report",
      description: el("details").value,
      project: el("project").value,
    });
    if (res.error) throw Error(res.error);
    el("start").hidden = res.mode !== "off";
    el("recording").hidden = res.mode === "off";
    el("status").textContent =
      res.mode === "off"
        ? "Ready"
        : res.mode === "debugger"
          ? "Recording · Debugger"
          : "Recording · Reduced mode";
    return res.report;
  };
  for (const id of ["start", "stop", "shot", "export", "send"])
    el(id).onclick = async () => {
      try {
        el("message").textContent = "";
        if (id === "export") {
          const url = URL.createObjectURL(
            new Blob([offline(await request("report"))], { type: "text/html" }),
          );
          await chrome.downloads.download({
            url,
            filename: "tracepin.html",
            saveAs: false,
          });
          setTimeout(() => URL.revokeObjectURL(url), 30000);
          el("message").textContent = "Exported";
        } else if (id === "send") {
          const url = new URL(el("api").value);
          if (
            url.protocol === "https:" &&
            !(await chrome.permissions.request({
              origins: [url.origin + "/*"],
            }))
          )
            throw Error("Host access declined");
          const { id: issue } = await submit(
            el("api").value,
            await request("report"),
          );
          el("message").textContent = "Sent " + issue;
        } else {
          await request(id);
          if (id === "shot") el("message").textContent = "Screenshot captured";
        }
      } catch (e) {
        el("message").textContent = (e as Error).message;
      }
    };
  await request("status");
}
void init();
