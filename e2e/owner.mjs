import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";

const password = process.env.DASHBOARD_PASSWORD;
assert(password, "Set a disposable DASHBOARD_PASSWORD for the smoke test");
const port = Number(process.env.PORT ?? 8080);
const url = `http://127.0.0.1:${port}/api/reports`;
const options = { redirect: "error", signal: AbortSignal.timeout(90000) };

async function waitForDashboard() {
  while (true) {
    try {
      return await fetch(url, options);
    } catch (error) {
      if (error.cause?.code !== "ECONNREFUSED") throw error;
      await sleep(500);
    }
  }
}

const anonymous = await waitForDashboard();
assert.equal(anonymous.status, 401, "Anonymous report access must be denied");
assert.match(anonymous.headers.get("www-authenticate") ?? "", /^Basic /i);

const auth = Buffer.from("owner:" + password).toString("base64");
const owner = await fetch(url, {
  ...options,
  headers: { Authorization: "Basic " + auth },
});
assert.equal(owner.status, 200, "Owner login failed");
const reports = await owner.json();
assert(
  Array.isArray(reports) && reports.length === 0,
  "Expected an empty workspace",
);
console.log("Owner login verified on an empty workspace");
