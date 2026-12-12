import type { NextApiRequest, NextApiResponse } from "next";
import { timingSafeEqual } from "node:crypto";
export const config = { api: { responseLimit: false } };
export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse,
) {
  const parts = req.query.path;
  if (
    !Array.isArray(parts) ||
    parts[0] !== "reports" ||
    !parts.every((x) => /^[a-zA-Z0-9_-]+$/.test(x))
  )
    return res.status(404).end();
  const password = process.env.DASHBOARD_PASSWORD;
  if (password) {
    const actual = Buffer.from(req.headers.authorization ?? "");
    const expected = Buffer.from(
      "Basic " + Buffer.from("owner:" + password).toString("base64"),
    );
    if (
      actual.length !== expected.length ||
      !timingSafeEqual(actual, expected)
    ) {
      res.setHeader("WWW-Authenticate", 'Basic realm="Tracepin"');
      return res.status(401).end();
    }
  }
  if (req.method !== "GET" && req.headers["x-tracepin"] !== "dashboard")
    return res.status(403).end();
  const queryIndex = req.url?.indexOf("?") ?? -1;
  const search = queryIndex >= 0 ? req.url!.slice(queryIndex) : "";
  const r = await fetch(
    process.env.API_BASE_URL + "/" + parts.join("/") + search,
    {
      method: req.method ?? "GET",
      headers: {
        Authorization: "Bearer " + process.env.API_KEY,
        "Content-Type": "application/json",
      },
      ...(req.method === "PATCH" ? { body: JSON.stringify(req.body) } : {}),
    },
  );
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "application/json");
  res.status(r.status).send(await r.text());
}
