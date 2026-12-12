import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./e2e",
  workers: 1,
  timeout: 60000,
  expect: { timeout: 10000 },
  use: { baseURL: "http://127.0.0.1:3200", channel: "chromium" },
  webServer: {
    gracefulShutdown: { signal: "SIGTERM", timeout: 6000 },
    command:
      (process.platform === "win32" ? "" : "exec ") +
      "node e2e/server.mjs start",
    url: "http://127.0.0.1:3200",
    timeout: 90000,
    stdout: "pipe",
    stderr: "pipe",
  },
});
