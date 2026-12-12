import type { Report, State } from "@tracepin/capture-core";
export type Summary = Omit<Report, "events" | "replay">;
export interface Detail extends Report {
  geminiEnabled?: boolean;
  brief: {
    repro: string[];
    stack: string | null;
    regression: string;
    har: unknown;
  };
  integrations: { provider: string; configured: boolean }[];
  links: { provider: string; external: string }[];
}
export const states: State[] = ["open", "in_progress", "resolved"];
export const names = {
  open: "Open",
  in_progress: "In progress",
  resolved: "Resolved",
};
export function age(at: number) {
  const minutes = Math.max(0, Math.floor((Date.now() - at) / 60000));
  return minutes < 1
    ? "now"
    : minutes < 60
      ? minutes + "m"
      : minutes < 1440
        ? Math.floor(minutes / 60) + "h"
        : Math.floor(minutes / 1440) + "d";
}
export async function api<T>(
  path = "",
  method = "GET",
  body?: object,
): Promise<T> {
  const res = await fetch("/api/reports" + path, {
    method,
    headers: { "Content-Type": "application/json", "X-Tracepin": "dashboard" },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (!res.ok)
    throw Error("Could not load or update report (" + res.status + ")");
  return res.json();
}
