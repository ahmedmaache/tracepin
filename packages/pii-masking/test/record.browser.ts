import { record, type eventWithTime } from "rrweb";
import { expect, it, vi } from "vitest";
import { maskedRecorderOptions } from "../src/index.js";

it("only emits redacted snapshots, inputs and DOM mutations, retaining layout", async () => {
  const root = document.createElement("section");
  root.innerHTML =
    '<div class="rr-block"><em>passportPrivate</em></div><span data-private>namePrivate</span><b class="tenant">businessPrivate</b><button>Keep this label</button><input value="initialPrivate" type="password" required><input type="hidden" value="hiddenPrivate"><input type="checkbox" value="checkboxPrivate"><textarea>notesPrivate</textarea><p>guest@example.com</p><a href="/home?x=queryPrivate">Open</a>';
  document.body.append(root);
  const events: eventWithTime[] = [];
  const stop = record(maskedRecorderOptions((e) => events.push(e), ".tenant"));
  try {
    expect(stop).toBeTypeOf("function");
    expect(JSON.stringify(events)).toContain("Keep this label");
    root.querySelector("span")!.firstChild!.textContent = "changedPrivate";
    root.querySelector("b")!.textContent = "otherPrivate";
    const input = root.querySelector("input")!;
    input.value = "passwordPrivate";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    root.querySelectorAll("input")[2]!.click();
    root.querySelector("button")!.textContent = "Updated label";
    await vi.waitFor(() =>
      expect(JSON.stringify(events)).toContain("Updated label"),
    );
    const sent = JSON.stringify(events);
    expect(sent).toContain("required");
    expect(sent).toContain("rr_width");
    expect(sent).toContain("********");
    expect(sent).not.toMatch(/Private|guest@example\.com/);
    expect(events.some((e) => e.type === 3 && e.data.source === 5)).toBe(true);
    expect(input.value).toBe("passwordPrivate");
  } finally {
    stop?.();
    root.remove();
  }
});
