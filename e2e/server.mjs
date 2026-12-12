import { WebSocketServer } from "ws";
import { createServer } from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
Object.assign(process.env, {
  PORT: "3200",
  WEB_HOST: "127.0.0.1",
  API_HOST: "127.0.0.1",
  API_PORT: "3210",
  API_BASE_URL: "http://127.0.0.1:3210",
  SEED_DEMO: "true",
  API_KEY: "local-e2e-write",
  READONLY_KEY: "local-e2e-read",
  INGEST_SECRET: "local-e2e-secret",
  PROJECTS: "demo",
  DATA_DIR: mkdtempSync(join(tmpdir(), "tracepin-suite-")),
  ALLOWED_ORIGINS: "http://127.0.0.1:3215,http://127.0.0.1:3200",
  DATABASE_URL: "",
  S3_BUCKET: "",
  DASHBOARD_PASSWORD: "",
  GEMINI_API_KEY: "",
});
const server = createServer((req, res) => {
  const path = req.url.split("?")[0];
  if (path === "/graphql") {
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Set-Cookie", "secret=cookiePrivate");
    return res.end(
      JSON.stringify({
        errors: [
          { message: "Rejected guest@example.com", token: "jsonPrivate" },
        ],
      }),
    );
  }
  if (path === "/missing") {
    res.statusCode = 404;
    return res.end("missing");
  }
  if (path === "/sse") {
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    return res.end("data: ok\n\n");
  }
  res.setHeader("Content-Type", "text/html");
  res.end(
    '<!doctype html><meta charset=utf-8><h1>Deterministic fixture</h1><input type=password id=password value="initialPrivate"><span data-private>AlicePrivate</span><div class=rr-block>passportPrivate</div><p>user@example.org</p><button id=save>Save</button><output>Waiting</output><script>document.querySelector("button").onclick=async()=>{console.warn("Saving guest@example.com",{password:"consolePrivate"});await fetch("/graphql?key=queryPrivate");const xhr=new XMLHttpRequest();xhr.open("GET","/missing");xhr.send();const ws=new WebSocket("ws://127.0.0.1:3215/ws");ws.onmessage=()=>ws.close();const sse=new EventSource("/sse");sse.onmessage=()=>sse.close();document.querySelector("output").textContent="Submitted";}</script>' +
      (path === "/widget"
        ? '<script src="http://127.0.0.1:3200/widget.js" data-project="demo"></script>'
        : ""),
  );
}).listen(3215, "127.0.0.1");
const wss = new WebSocketServer({ server });
wss.on("connection", (connection) => connection.send("ok"));
for (const signal of ["SIGINT", "SIGTERM"])
  process.once(signal, () => server.close());
await import("../scripts/run.mjs");
