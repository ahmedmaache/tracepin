import { it, expect, vi } from "vitest";
import { InstantReplay } from "../src/buffer.js";
import { wallClock, type ReplayEvent } from "../src/index.js";
it("expires old data and starts replay at the first complete checkpoint", () => {
  const b = new InstantReplay();
  vi.spyOn(Date, "now").mockReturnValue(125000);
  for (const [timestamp, type] of [
    [1, 2],
    [4999, 3],
    [5001, 3],
    [6000, 4],
    [6001, 2],
    [13000, 3],
  ] as const) {
    b.record({ timestamp, type } as ReplayEvent);
    b.add({ at: timestamp, kind: "action", message: "click" });
  }
  expect(b.snapshot().events.map((e) => e.at)).toEqual([
    5001, 6000, 6001, 13000,
  ]);
  expect(b.snapshot().replay.map((e) => e.timestamp)).toEqual([
    6000, 6001, 13000,
  ]);
  expect(b.snapshot(200000)).toEqual({ events: [], replay: [] });
  vi.restoreAllMocks();
});
it("relates monotonic browser timestamps and epoch times", () => {
  const epoch = Date.now();
  expect(wallClock(epoch)).toBe(epoch);
  expect(Math.abs(wallClock(performance.now()) - epoch)).toBeLessThan(10);
});
