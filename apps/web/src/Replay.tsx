import { useEffect, useRef, useState } from "react";
import type { Replayer } from "@rrweb/replay";
import {
  Camera,
  ChevronDown,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  CircleAlert,
  Flame,
  Globe,
  LockKeyhole,
  Maximize,
  Minimize,
  MousePointer2,
  Pause,
  Play,
  RotateCcw,
  Search,
  Terminal,
  VideoOff,
  X,
  Activity,
} from "lucide-react";
import type { TimelineEvent } from "@tracepin/capture-core";
import type { Detail } from "./model";
const clock = (ms: number) =>
  [Math.floor(ms / 60000), Math.floor(ms / 1000) % 60]
    .map((n) => String(Math.max(0, n)).padStart(2, "0"))
    .join(":");
const kinds = {
  all: ["All events", Activity],
  console: ["Console", Terminal],
  network: ["Network", Globe],
  error: ["Errors", CircleAlert],
  screenshot: ["Screenshots", Camera],
  rage: ["Rage clicks", Flame],
  action: ["Actions", MousePointer2],
} as const;
type Kind = keyof typeof kinds;
const label = {
  console: "Console",
  network: "Network",
  error: "Error",
  screenshot: "Screenshot",
  rage: "Rage click",
  action: "Action",
};
export function Replay({ report: r }: { report: Detail }) {
  const host = useRef<HTMLDivElement>(null),
    container = useRef<HTMLElement>(null),
    player = useRef<Replayer | null>(null);
  const start = r.replay[0]?.timestamp ?? r.events[0]?.at ?? 0;
  const total = Math.max(
    1,
    (r.replay.at(-1)?.timestamp ?? r.events.at(-1)?.at ?? start) - start,
  );
  const initial = Math.min(
    total,
    Math.max(
      0,
      (r.events.find((e) => e.kind === "error")?.at ?? start) - start + 500,
    ),
  );
  const [time, setTime] = useState(initial),
    [playing, setPlaying] = useState(false),
    [speed, setSpeed] = useState(1);
  const [fullscreen, setFullscreen] = useState(false),
    [filter, setFilter] = useState<Kind>("all"),
    [query, setQuery] = useState(""),
    [expanded, setExpanded] = useState(-1),
    [failed, setFailed] = useState(false);
  const viewport = r.context.viewport;
  const playable = r.replay.length >= 2 && !failed;
  const progress = (at: number) =>
    Math.min(100, Math.max(0, (at / total) * 100)) + "%";
  useEffect(() => {
    const root = host.current;
    if (!root || !playable) return;
    let cancelled = false;
    const resize = () => {
      const p = player.current;
      if (!p) return;
      const scale = Math.min(
        root.clientWidth / (p.iframe.offsetWidth || viewport.width),
        root.clientHeight / (p.iframe.offsetHeight || viewport.height),
      );
      p.wrapper.style.transform = "translate(-50%, -50%) scale(" + scale + ")";
    };
    const changed = () => setFullscreen(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", changed);
    const observer = new ResizeObserver(resize);
    observer.observe(root);
    import("@rrweb/replay")
      .then(({ Replayer }) => {
        if (cancelled) return;
        const p = new Replayer(structuredClone(r.replay), {
          root,
          mouseTail: false,
          showWarning: false,
          showDebug: false,
          triggerFocus: false,
          loadTimeout: 3000,
        });
        player.current = p;
        p.on("resize", () => requestAnimationFrame(resize));
        p.on("finish", () => {
          setPlaying(false);
          setTime(total);
        });
        p.pause(initial);
        resize();
      })
      .catch(() => setFailed(true));
    return () => {
      cancelled = true;
      observer.disconnect();
      document.removeEventListener("fullscreenchange", changed);
      player.current?.destroy();
      player.current = null;
      root.replaceChildren();
    };
  }, [r.id, playable]);
  useEffect(() => {
    if (!playing) return;
    const handle = setInterval(() => {
      const at = player.current?.getCurrentTime() ?? 0;
      setTime(Math.min(total, at));
      if (at >= total) setPlaying(false);
    }, 60);
    return () => clearInterval(handle);
  }, [playing, total]);
  function seek(to: number) {
    const next = Math.min(total, Math.max(0, to));
    player.current?.pause(next);
    setPlaying(false);
    setTime(next);
  }
  function toggle() {
    if (playing) {
      player.current?.pause();
      setPlaying(false);
    } else {
      player.current?.play(time >= total ? 0 : time);
      setPlaying(true);
    }
  }
  const entries = r.events
    .map((e, i) => ({ e, i }))
    .filter(
      ({ e }) =>
        (filter === "all" || filter === e.kind) &&
        JSON.stringify({ ...e, image: undefined })
          .toLowerCase()
          .includes(query.trim().toLowerCase()),
    );
  const current = r.events.findLastIndex((e) => e.at - start <= time);
  const details = (e: TimelineEvent) => ({
    timestamp: new Date(e.at).toISOString(),
    ...e,
    at: undefined,
    image: undefined,
    kind: undefined,
    message: undefined,
  });
  return (
    <>
      <section className="player card" ref={container}>
        <div className="browser">
          <span className="dots">
            <i />
            <i />
            <i />
          </span>
          <span className="address">
            <LockKeyhole size={13} />
            {r.url.replace(/^https?:\/\//, "")}
          </span>
          <span className="replaytag">
            <i />
            Session replay
          </span>
        </div>
        {playable ? (
          <>
            <div
              className="stage"
              style={{ aspectRatio: viewport.width + "/" + viewport.height }}
              ref={host}
            />
            <div className="controls">
              <button
                aria-label={playing ? "Pause" : "Play"}
                className="play"
                onClick={toggle}
              >
                {playing ? (
                  <Pause size={16} fill="currentColor" />
                ) : time >= total ? (
                  <RotateCcw size={17} />
                ) : (
                  <Play size={16} fill="currentColor" />
                )}
              </button>
              <button
                className="skip"
                title="Back 5 seconds"
                onClick={() => seek(time - 5000)}
              >
                <ChevronsLeft size={19} />
              </button>
              <button
                className="skip"
                title="Forward 5 seconds"
                onClick={() => seek(time + 5000)}
              >
                <ChevronsRight size={19} />
              </button>
              <span className="time">
                {clock(time)} <span>/ {clock(total + 99)}</span>
              </span>
              <div className="scrub">
                <div className="track">
                  <div style={{ width: progress(time) }} />
                  {r.events.map(
                    (e, i) =>
                      ["error", "rage", "screenshot"].includes(e.kind) && (
                        <i
                          key={i}
                          className={e.kind}
                          style={{ left: progress(e.at - start) }}
                        />
                      ),
                  )}
                </div>
                <input
                  aria-label="Replay position"
                  type="range"
                  min={0}
                  max={total}
                  step={1}
                  value={time}
                  onChange={(e) => seek(+e.target.value)}
                />
              </div>
              <label className="speed">
                {speed}×<ChevronDown size={13} />
                <select
                  aria-label="Playback speed"
                  value={speed}
                  onChange={(e) => {
                    const n = +e.target.value;
                    setSpeed(n);
                    player.current?.setConfig({ speed: n });
                  }}
                >
                  {[0.5, 1, 1.5, 2, 4].map((n) => (
                    <option value={n} key={n}>
                      {n}×
                    </option>
                  ))}
                </select>
              </label>
              <button
                title="Fullscreen"
                onClick={() =>
                  fullscreen
                    ? document.exitFullscreen()
                    : container.current?.requestFullscreen()
                }
              >
                {fullscreen ? <Minimize size={18} /> : <Maximize size={18} />}
              </button>
            </div>
          </>
        ) : (
          <div className="empty">
            <VideoOff />
            {failed
              ? "This recording could not be played"
              : "No replay was captured"}
            <p>{r.description}</p>
          </div>
        )}
      </section>
      <section className="timeline card">
        <div className="tlhead">
          <h2>Timeline</h2>
          <span className="count">{r.events.length}</span>
          <div className="grow" />
          <label className="search">
            <Search size={15} />
            <input
              aria-label="Search events"
              placeholder="Search events"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {query && (
              <button onClick={() => setQuery("")}>
                <X size={15} />
              </button>
            )}
          </label>
        </div>
        <div className="tabs">
          {(Object.keys(kinds) as Kind[]).map((key) => {
            const [name, Icon] = kinds[key];
            return (
              <button
                className={(key === filter ? "selected " : "") + key}
                key={key}
                onClick={() => setFilter(key)}
              >
                {key !== "all" && <Icon size={15} />}
                {name}
              </button>
            );
          })}
        </div>
        <div className="log">
          {entries.map(({ e, i }) => {
            const Icon = kinds[e.kind][1];
            return (
              <div
                className={
                  "entry " + (i === current && playable ? "current" : "")
                }
                key={i}
              >
                <button
                  className="event"
                  onClick={() => {
                    setExpanded(i === expanded ? -1 : i);
                    if (playable) seek(e.at - start);
                  }}
                >
                  <span className="mono">
                    {clock(e.at - start)}.
                    {String(Math.max(0, e.at - start) % 1000).padStart(3, "0")}
                  </span>
                  <span className={"etype " + e.kind}>
                    <Icon size={14} />
                    {label[e.kind]}
                  </span>
                  <span
                    className={
                      "message " +
                      (e.level === "error" || e.kind === "error" ? "red" : "")
                    }
                  >
                    {e.message}
                  </span>
                  {e.status != null && (
                    <span
                      className={
                        e.status >= 400 || !e.status ? "bad code" : "good code"
                      }
                    >
                      {e.status}
                    </span>
                  )}
                  {e.duration != null && (
                    <span className="ms">{e.duration} ms</span>
                  )}
                  {expanded === i ? (
                    <ChevronDown size={15} />
                  ) : (
                    <ChevronRight size={15} />
                  )}
                </button>
                {expanded === i && (
                  <div className="payload">
                    <strong>{e.message}</strong>
                    {e.image && <img src={e.image} alt="Masked viewport" />}
                    <pre>{JSON.stringify(details(e), null, 2)}</pre>
                  </div>
                )}
              </div>
            );
          })}
          {!entries.length && <div className="empty">No matching events</div>}
        </div>
      </section>
    </>
  );
}
