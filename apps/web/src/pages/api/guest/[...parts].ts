import type { NextApiRequest, NextApiResponse } from "next";
export const config = { api: { bodyParser: false } };
export default async function guest(req: NextApiRequest, res: NextApiResponse) {
  const path = (req.query.parts as string[]).join("/");
  const asset = ["widget.js", "recorder.js"].includes(path);
  if (
    asset
      ? req.method !== "GET"
      : !["POST", "OPTIONS"].includes(req.method ?? "") ||
        !["v1/token", "v1/ingest"].includes(path)
  )
    return res.status(404).end();
  const origin = req.headers.origin;
  const allowed = process.env.ALLOWED_ORIGINS?.split(",") ?? [];
  const fetchSite = req.headers["sec-fetch-site"];
  const forwardedHost = String(
    req.headers["x-forwarded-host"] ?? req.headers.host ?? "",
  )
    .split(",")[0]
    ?.trim();
  const same =
    fetchSite === "same-origin" ||
    (!fetchSite &&
      Boolean(
        origin &&
        forwardedHost &&
        (origin === "https://" + forwardedHost ||
          origin === "http://" + forwardedHost),
      ));
  if (!asset && !same && origin && !allowed.includes(origin))
    return res.status(403).end();
  if (origin && allowed.includes(origin)) {
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader(
      "Access-Control-Allow-Headers",
      "Authorization, Content-Type",
    );
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  }
  if (req.method === "OPTIONS") return res.status(204).end();
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const part of req) {
    size += part.length;
    if (size > 16 * 1024 * 1024) return res.status(413).end();
    chunks.push(part);
  }
  const r = await fetch(process.env.API_BASE_URL + "/" + path, {
    method: req.method!,
    headers: {
      "Content-Type": req.headers["content-type"] ?? "application/json",
      Authorization: req.headers.authorization ?? "",
      ...(!same && origin ? { Origin: origin } : {}),
    },
    ...(!asset ? { body: Buffer.concat(chunks) } : {}),
  });
  res.setHeader("Content-Type", r.headers.get("Content-Type")!);
  res.status(r.status).send(await r.text());
}
