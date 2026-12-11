import { chromium } from "@playwright/test";
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
const path = process.env.CHROMIUM_PATH ?? "/usr/bin/chromium";
const browser = await chromium.launch(
  existsSync(path) ? { executablePath: path } : {},
);
try {
  const page = await browser.newPage({
    viewport: { width: 1200, height: 548 },
  });
  await page.route("**/*", async (route) =>
    route.fulfill(
      route.request().url().endsWith(".jpg")
        ? { path: "../web/public/sofa.jpg", contentType: "image/jpeg" }
        : {
            body: await readFile("seeds/store.html"),
            contentType: "text/html",
          },
    ),
  );
  await page.goto("https://forma.store/products/luna-sofa");
  await page.clock.install({ time: new Date("2026-01-01T00:00:00Z") });
  await page.clock.pauseAt(new Date("2026-01-01T00:00:01Z"));
  await page.addScriptTag({ path: "../widget/dist/recorder.js" });
  await page.clock.runFor(500);
  await page.mouse.move(280, 206);
  await page.clock.runFor(3250);
  await page.mouse.move(710, 351, { steps: 12 });
  await page.clock.runFor(1950);
  await page.mouse.move(838, 413, { steps: 6 });
  await page.clock.runFor(1400);
  for (let i = 0; i < 3; i++) {
    await page.mouse.click(951, 445);
    await page.clock.runFor(220);
  }
  await page.clock.runFor(3000);
  await page.locator("button").evaluate((el) => (el.style.opacity = "0.67"));
  await page.clock.runFor(1200);
  await page.locator("button").evaluate((el) => (el.style.opacity = "1"));
  await page.mouse.move(822, 440);
  await page.clock.runFor(2000);
  await page.mouse.click(946, 447);
  await page.clock.runFor(10000);
  await page.mouse.move(654, 290);
  await page.clock.runFor(600);
  const data = await page.evaluate(() => window.tracepinRecorder.snapshot());
  const start = data.replay[0].timestamp;
  for (const e of data.replay) {
    e.timestamp -= start;
    if (e.type === 3 && e.data.positions)
      for (const p of e.data.positions)
        p.timeOffset = Math.min(0, p.timeOffset);
  }
  const raw = JSON.stringify(data).replaceAll(
    "https://forma.store/sofa.jpg",
    "/sofa.jpg",
  );
  await writeFile("seeds/replay.json", raw);
  console.log(
    "Recorded",
    data.replay.length,
    "events",
    data.replay.at(-1).timestamp,
    "ms",
    data.context,
  );
} finally {
  await browser.close();
}
