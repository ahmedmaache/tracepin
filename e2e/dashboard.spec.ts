import { test, expect } from "@playwright/test";
test("replay controls, timeline filters, board, AI brief and revocable shares", async ({
  page,
  request,
}) => {
  await page.goto("/#TP-128", { waitUntil: "domcontentloaded" });
  await expect(
    page.frameLocator(".stage iframe").locator("#add-to-cart"),
  ).toContainText("Add to cart");
  await page.getByLabel("Play", { exact: true }).click();
  await expect(page.getByLabel("Pause")).toBeVisible();
  await page.getByLabel("Pause").click();
  await page.getByRole("button", { name: "Errors", exact: true }).click();
  await expect(page.locator(".event")).toHaveCount(2);
  await page.getByLabel("Search events").fill("TypeError");
  await expect(page.locator(".event")).toHaveCount(1);
  await page.locator(".event").click();
  await expect(page.locator(".payload")).toContainText("ProductForm.tsx");
  await expect(page.getByLabel("Replay position")).toHaveValue("7210");
  await page.getByRole("button", { name: "AI brief" }).click();
  await expect(page.getByText("Reproduction steps")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Analyze with Gemini" }),
  ).toHaveCount(0);
  await page.getByText("Regression test").click();
  await expect(page.locator(".modal pre")).toContainText("await page.locator");
  await page.getByLabel("Close", { exact: true }).click();
  await page.getByRole("button", { name: "Share", exact: true }).click();
  await page.getByText("Create share link").click();
  const url = await page.getByText("View report").getAttribute("href");
  expect((await request.get(url!)).status()).toBe(200);
  expect(await (await request.get(url + ".md")).text()).toContain(
    "Regression".toLowerCase(),
  );
  expect((await (await request.get(url + ".json")).json()).id).toBe("TP-128");
  await page.getByText("Revoke all links for this report").click();
  await expect(page.getByRole("status")).toContainText("revoked");
  expect((await request.get(url + ".json")).status()).toBe(404);
  await page.getByLabel("Close", { exact: true }).click();
  await page.getByRole("button", { name: "Board", exact: true }).click();
  const card = page.locator("article").filter({ hasText: "TP-128" });
  await card.getByLabel("Issue status").selectOption("in_progress");
  await expect(page.locator(".lanes section").nth(1)).toContainText("TP-128");
  await card.getByTitle("Open report").click();
  await expect(page.getByLabel("Issue status")).toHaveValue("in_progress");
});
test("guest pin sends element context, logs and redacted replay", async ({
  page,
  request,
}) => {
  await page.goto("http://127.0.0.1:3215/widget");
  await page.waitForFunction(() => "tracepinRecorder" in window);
  await page.click("#save");
  await page.getByText("＋ Feedback").click();
  await page.click("#save");
  await page.getByLabel("Title").fill("Fixture problem");
  await page.getByLabel("Description").fill("Email guest@example.com");
  await page.getByText("Send feedback").click();
  await expect(page.getByText("✓ Feedback sent")).toBeVisible();
  const list = await (await request.get("/api/reports")).json();
  const id = list.find(
    (r: { title: string }) => r.title === "Fixture problem",
  ).id;
  const report = await (await request.get("/api/reports/" + id)).json();
  expect(report.context.selector).toBe("#save");
  expect(report.replay.length).toBeGreaterThan(0);
  expect(report.brief.har.log.entries.length).toBeGreaterThan(0);
  expect(JSON.stringify(report)).not.toMatch(/Private|guest@example/);
});
test("report a dashboard element using the built-in guest flow", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "New report" }).click();
  await page.getByText("Select an element", { exact: true }).click();
  await expect(page.getByText("Select an element · Cancel")).toBeVisible();
  await page.locator(".logo").click();
  await page.getByLabel("Title").fill("Logo alignment");
  await page.getByText("Send feedback").click();
  await expect(
    page.getByRole("heading", { name: "Logo alignment" }),
  ).toBeVisible();
});
test("Gemini analysis is opt-in and the local brief survives a provider error", async ({
  page,
}) => {
  let requests = 0;
  await page.route("**/api/reports/TP-128", async (route) => {
    const response = await route.fetch();
    const report = await response.json();
    await route.fulfill({ response, json: { ...report, geminiEnabled: true } });
  });
  await page.route("**/api/reports/TP-128/gemini", async (route) => {
    expect(route.request().method()).toBe("POST");
    requests++;
    if (requests === 1)
      await route.fulfill({ json: { analysis: "Check the cart response." } });
    else await route.fulfill({ status: 502, json: { error: "Unavailable" } });
  });
  await page.goto("/#TP-128", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "AI brief" }).click();
  const button = page.getByRole("button", { name: "Analyze with Gemini" });
  await expect(button).toBeVisible();
  expect(requests).toBe(0);
  await button.click();
  await expect(page.getByText("Check the cart response.")).toBeVisible();
  await page.getByRole("button", { name: "Analyze again" }).click();
  await expect(page.getByText(/Gemini is unavailable/)).toBeVisible();
  await expect(page.getByText("Reproduction steps")).toBeVisible();
  expect(requests).toBe(2);
});
