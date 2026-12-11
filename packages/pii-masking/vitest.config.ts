import { defineConfig } from "vitest/config";
import { playwright } from "@vitest/browser-playwright";
import { existsSync } from "node:fs";

const executablePath =
  process.env.CHROMIUM_PATH ??
  (existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined);

export default defineConfig({
  test: {
    coverage: { provider: "v8", include: ["src/**"] },
    projects: [
      { test: { name: "unit", include: ["test/*.test.ts"] } },
      {
        test: {
          name: "browser",
          include: ["test/*.browser.ts"],
          browser: {
            enabled: true,
            headless: true,
            instances: [{ browser: "chromium" }],
            provider: playwright({
              launchOptions: executablePath ? { executablePath } : {},
            }),
          },
        },
      },
    ],
  },
});
