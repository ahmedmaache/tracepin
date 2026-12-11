import { PGlite } from "@electric-sql/pglite";
import { Pool } from "pg";
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
} from "@aws-sdk/client-s3";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, dirname } from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { gzipSync, gunzipSync } from "node:zlib";
import type {
  Capture,
  Report,
  ReplayEvent,
  State,
} from "@tracepin/capture-core";
import { fingerprint, symbolicate } from "./analysis.js";
import type { EncodedSourceMap } from "@jridgewell/trace-mapping";

export const hash = (s: string) => createHash("sha256").update(s).digest("hex");
export interface StorageOptions {
  dir: string;
  database?: string;
  bucket?: string;
  endpoint?: string;
}
export type Summary = Omit<Report, "events" | "replay">;
export type Filters = {
  project?: string;
  route?: string;
  status?: string;
  errorType?: string;
  query?: string;
};
type Row = {
  id: string;
  meta: Omit<Report, "replay">;
  recording: string;
  count: number;
  updated: string;
  state: State;
  created: string;
  comments: Report["comments"];
  prs: string[];
};
const metadata = (r: Row) => ({
  ...r.meta,
  id: r.id,
  state: r.state,
  count: r.count,
  createdAt: Number(r.created),
  updatedAt: Number(r.updated),
  comments: r.comments,
  pullRequests: r.prs,
});

export async function openStore(options: StorageOptions) {
  const db = options.database
    ? new Pool({ connectionString: options.database })
    : new PGlite(
        options.dir === ":memory:" ? undefined : join(options.dir, "pg"),
      );
  const sql = async <T = Row>(s: string, params: unknown[] = []) => {
    const result =
      db instanceof Pool
        ? await db.query(s, params)
        : await db.query(s, params);
    return result.rows as T[];
  };
  await sql(
    "CREATE TABLE IF NOT EXISTS reports (id text primary key, project text not null, fingerprint text not null, meta jsonb not null, recording text not null, count int default 1, created bigint, updated bigint, state text default 'open', comments jsonb default '[]', prs jsonb default '[]', unique(project,fingerprint))",
  );
  await sql(
    "CREATE TABLE IF NOT EXISTS shares (hash text primary key, issue text references reports(id) on delete cascade, created bigint)",
  );
  await sql(
    "CREATE TABLE IF NOT EXISTS links (provider text, external text, issue text references reports(id) on delete cascade, primary key(provider,external))",
  );
  const s3 = options.bucket
    ? new S3Client({
        region: process.env.AWS_REGION ?? "us-east-1",
        ...(options.endpoint
          ? { endpoint: options.endpoint, forcePathStyle: true }
          : {}),
      })
    : null;
  const memory = new Map<string, Buffer>();
  async function put(key: string, content: string) {
    const bytes = gzipSync(content);
    if (s3)
      await s3.send(
        new PutObjectCommand({
          Bucket: options.bucket!,
          Key: key,
          Body: bytes,
          ContentType: "application/gzip",
        }),
      );
    else if (options.dir === ":memory:") memory.set(key, bytes);
    else {
      const path = join(options.dir, "objects", key);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, bytes);
    }
  }
  async function get(key: string) {
    const bytes = s3
      ? await (
          await s3.send(
            new GetObjectCommand({ Bucket: options.bucket!, Key: key }),
          )
        ).Body!.transformToByteArray()
      : options.dir === ":memory:"
        ? memory.get(key)!
        : await readFile(join(options.dir, "objects", key));
    return gunzipSync(bytes).toString();
  }
  async function writeReplay(events: ReplayEvent[]) {
    const sheets = new Map<string, string>();
    const chunks: string[] = [];
    for (let i = 0; i < events.length; i += 250) {
      const part = JSON.stringify(events.slice(i, i + 250), (k, v) => {
        if (k === "_cssText" && typeof v === "string") {
          const id = hash(v);
          sheets.set(id, v);
          return { sheet: id };
        }
        return v;
      });
      const key = "chunks/" + hash(part) + ".json.gz";
      await put(key, part);
      chunks.push(key);
    }
    for (const [id, text] of sheets)
      await put("styles/" + id + ".css.gz", text);
    const manifest = JSON.stringify({ chunks, styles: [...sheets.keys()] });
    const key = "replays/" + hash(manifest) + ".json.gz";
    await put(key, manifest);
    return key;
  }
  async function readReplay(key: string) {
    const index: { chunks: string[]; styles: string[] } = JSON.parse(
      await get(key),
    );
    const styles = new Map<string, string>();
    for (const id of index.styles)
      styles.set(id, await get("styles/" + id + ".css.gz"));
    const events: ReplayEvent[] = [];
    for (const chunk of index.chunks)
      events.push(
        ...JSON.parse(await get(chunk), (k, v) =>
          k === "_cssText" && v?.sheet ? styles.get(v.sheet) : v,
        ),
      );
    return events;
  }
  async function report(id: string): Promise<Report | undefined> {
    const [r] = await sql("SELECT * FROM reports WHERE id=$1", [id]);
    if (r) return { ...metadata(r), replay: await readReplay(r.recording) };
  }
  async function list(f: Filters = {}) {
    const rows = await sql(
      "SELECT id,recording,count,updated,state,created,comments,prs,meta - 'events' as meta FROM reports WHERE ($1='' OR project=$1) AND ($2='' OR state=$2) AND ($3='' OR meta->>'route' ILIKE '%'||$3||'%') AND ($4='' OR meta->>'errorType'=$4) AND ($5='' OR concat_ws(' ',id,meta->>'title',meta->>'description',meta->>'route') ILIKE '%'||$5||'%') ORDER BY updated DESC LIMIT 200",
      [
        f.project ?? "",
        f.status ?? "",
        f.route ?? "",
        f.errorType ?? "",
        f.query ?? "",
      ],
    );
    return rows.map((r) => {
      const { events, ...summary } = metadata(r);
      return summary;
    });
  }
  const mapKey = (project: string, id: string) =>
    "maps/" + hash(project + ":" + id) + ".json.gz";
  async function ingest(capture: Capture, now = Date.now()) {
    const { replay, ...data } = capture;
    if (data.debugId) {
      let map: EncodedSourceMap | undefined;
      try {
        map = JSON.parse(await get(mapKey(data.project, data.debugId)));
      } catch {
        /* A build may not have uploaded a map yet. */
      }
      if (map) symbolicate(data.events, map);
    }
    const fields = fingerprint(data);
    const key = await writeReplay(replay);
    const id = "TP-" + randomUUID().slice(0, 8).toUpperCase();
    const [row] = await sql(
      "INSERT INTO reports(id,project,fingerprint,meta,recording,created,updated) VALUES ($1,$2,$3,$4,$5,$6,$6) ON CONFLICT(project,fingerprint) DO UPDATE SET meta=EXCLUDED.meta, recording=EXCLUDED.recording, updated=EXCLUDED.updated, count=reports.count+1, state=CASE WHEN reports.state='resolved' THEN 'open' ELSE reports.state END RETURNING *",
      [
        id,
        data.project,
        fields.fingerprint,
        JSON.stringify({ ...data, ...fields }),
        key,
        now,
      ],
    );
    return { id: row!.id, count: row!.count };
  }
  async function change(
    id: string,
    action: { state?: State; comment?: string; pr?: string },
  ) {
    const now = Date.now();
    const [r] = await sql(
      "UPDATE reports SET state=coalesce($2,state),comments=comments || $3::jsonb,prs=prs || $4::jsonb,updated=$5 WHERE id=$1 RETURNING *",
      [
        id,
        action.state ?? null,
        JSON.stringify(
          action.comment ? [{ body: action.comment, at: now }] : [],
        ),
        JSON.stringify(action.pr ? [action.pr] : []),
        now,
      ],
    );
    return r ? metadata(r) : undefined;
  }
  return {
    ingest,
    list,
    report,
    change,
    sql,
    uploadMap: (project: string, id: string, map: EncodedSourceMap) =>
      put(mapKey(project, id), JSON.stringify(map)),
    async close() {
      s3?.destroy();
      if (db instanceof Pool) await db.end();
      else await db.close();
    },
  };
}
export type Store = Awaited<ReturnType<typeof openStore>>;
