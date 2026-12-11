import { isFailure, type Capture } from "@tracepin/capture-core";
declare const VIEWER: string;
declare const PLAYER_STYLE: string;
const json = (v: unknown) => JSON.stringify(v).replaceAll("<", "\\u003c");
export function offline(capture: Capture) {
  const counts: Record<string, number> = { frames: capture.replay.length };
  const failures: { at: number; pointer: string }[] = [];
  capture.events.forEach((e, i) => {
    counts[e.kind] = (counts[e.kind] ?? 0) + 1;
    if (isFailure(e)) failures.push({ at: e.at, pointer: "/events/" + i });
  });
  const manifest = { version: 1, source: "#capture", counts, failures };
  return (
    '<!doctype html><meta charset="utf-8"><script id="ai-manifest" type="application/json">' +
    json(manifest) +
    "</script>" +
    "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; frame-src 'self' data: blob:\"><title>Tracepin replay</title><style>" +
    PLAYER_STYLE +
    'body{background:#101524;color:#ecf0ff;font:14px system-ui;padding:12px}button{padding:12px;background:#6359ef;color:white;border:0;border-radius:9px;margin-bottom:16px}#viewer{overflow:hidden;background:white}li{font-family:monospace;padding:6px;overflow-wrap:anywhere}</style><h1></h1><button>Play replay</button><div id="viewer"></div><ol></ol>' +
    '<script id="capture" type="application/json">' +
    json(capture) +
    "</script><script>" +
    VIEWER.replace(/<\/script/gi, "<\\/script") +
    "</script>"
  );
}
