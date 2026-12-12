import { useState, useEffect, type ReactNode } from "react";
import {
  Check,
  ChevronDown,
  CircleCheck,
  CircleDashed,
  CircleDot,
  Clock,
  Copy,
  ExternalLink,
  FileCode2,
  Link2,
  MessageSquare,
  Monitor,
  MoreHorizontal,
  Puzzle,
  Share2,
  Sparkles,
  X,
} from "lucide-react";
import type { State } from "@tracepin/capture-core";
import { age, api, names, states, type Detail } from "./model";
import { Replay } from "./Replay";
export function Logo() {
  return (
    <div className="logo">
      <svg width="33" height="34" viewBox="0 0 34 34" fill="none">
        <rect x="1" y="1" width="32" height="32" rx="10" fill="#6051e8" />
        <path
          d="M9 12.5 17 8l8 4.5-8 4.6-8-4.6Zm0 5 8 4.5 8-4.5M9 22.4l8 4.4 8-4.4"
          stroke="white"
          strokeWidth="2.3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      Tracepin
    </div>
  );
}
export function Status({ state }: { state: State }) {
  const Icon =
    state === "open"
      ? CircleDashed
      : state === "resolved"
        ? CircleCheck
        : CircleDot;
  return (
    <span className={"state " + state}>
      <Icon size={15} />
      {names[state]}
    </span>
  );
}
export function StatusControl({
  value,
  change,
}: {
  value: State;
  change: (s: State) => void;
}) {
  return (
    <label className="statusControl">
      <Status state={value} />
      <ChevronDown size={14} />
      <select
        aria-label="Issue status"
        value={value}
        onChange={(e) => change(e.target.value as State)}
      >
        {states.map((s) => (
          <option key={s} value={s}>
            {names[s]}
          </option>
        ))}
      </select>
    </label>
  );
}
export function Modal({
  title,
  children,
  close,
  wide = false,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
  wide?: boolean;
}) {
  useEffect(() => {
    const handle = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    document.addEventListener("keydown", handle);
    return () => document.removeEventListener("keydown", handle);
  }, [close]);
  return (
    <div
      className="backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={"modal card " + (wide ? "wide" : "")}
      >
        <div className="modalHead">
          <h2>{title}</h2>
          <button aria-label="Close" onClick={close}>
            <X size={20} />
          </button>
        </div>
        <div className="modalContent">{children}</div>
      </section>
    </div>
  );
}
function CopyButton({
  value,
  label = "Copy",
}: {
  value: string;
  label?: string;
}) {
  const [copied, set] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      const area = document.createElement("textarea");
      area.value = value;
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.append(area);
      area.select();
      try {
        document.execCommand("copy");
      } finally {
        area.remove();
      }
    }
    set(true);
    setTimeout(() => set(false), 1800);
  }
  return (
    <button className="btn" onClick={copy}>
      {copied ? <Check size={16} /> : <Copy size={16} />}
      {copied ? "Copied" : label}
    </button>
  );
}
function Gemini({ id }: { id: string }) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState("");
  const [error, setError] = useState(false);
  async function generate() {
    setBusy(true);
    setError(false);
    try {
      const response = await api<{ analysis: string }>(
        "/" + encodeURIComponent(id) + "/gemini",
        "POST",
      );
      setResult(response.analysis);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section>
      <h3>Gemini analysis</h3>
      <p>
        Send the masked title, viewport size and up to 20 event summaries to
        Google. Review suggestions before applying them.
      </p>
      <button className="btn primary" disabled={busy} onClick={generate}>
        {busy ? "Analyzing…" : result ? "Analyze again" : "Analyze with Gemini"}
      </button>
      {error && (
        <p role="alert">
          Gemini is unavailable. The original brief is still available below.
        </p>
      )}
      {result && (
        <pre aria-live="polite" style={{ whiteSpace: "pre-wrap" }}>
          {result}
        </pre>
      )}
    </section>
  );
}
function Brief({ r }: { r: Detail }) {
  const [tab, set] = useState("Overview");
  const data = r.brief;
  return (
    <>
      <div className="tabs">
        {["Overview", "Element", "Network HAR", "Regression test"].map((t) => (
          <button
            className={tab === t ? "selected" : ""}
            key={t}
            onClick={() => set(t)}
          >
            {t}
          </button>
        ))}
      </div>
      {tab === "Overview" ? (
        <>
          <h3>{r.title}</h3>
          <p>{r.description}</p>
          {r.geminiEnabled && <Gemini key={r.id} id={r.id} />}
          <h3>Reproduction steps</h3>
          <ol>
            {data.repro.map((s, i) => (
              <li key={i}>{s}</li>
            ))}
          </ol>
          <h3>Stack trace</h3>
          <pre>{data.stack || "No stack captured"}</pre>
          <h3>Console and errors</h3>
          <pre>
            {r.events
              .filter((e) => e.kind === "console" || e.kind === "error")
              .map((e) => e.message)
              .join("\n") || "No console events"}
          </pre>
        </>
      ) : tab === "Element" ? (
        <>
          <h3>{r.context.selector}</h3>
          <p>
            {r.context.component || "No component detected"} ·{" "}
            {r.context.viewport.breakpoint} · {r.context.viewport.width} ×{" "}
            {r.context.viewport.height}
          </p>
          <h3>Parent HTML</h3>
          <pre>{r.context.parentHTML}</pre>
          <h3>Computed styles</h3>
          <pre>{JSON.stringify(r.context.styles, null, 2)}</pre>
        </>
      ) : (
        <pre>
          {tab === "Network HAR"
            ? JSON.stringify(data.har, null, 2)
            : data.regression}
        </pre>
      )}
      <CopyButton
        label={tab === "Regression test" ? "Copy test" : "Copy brief"}
        value={
          tab === "Regression test"
            ? data.regression
            : JSON.stringify(data, null, 2)
        }
      />
    </>
  );
}
export function ReportDetail({
  report: r,
  refresh,
}: {
  report: Detail;
  refresh?: () => Promise<void>;
}) {
  const [modal, show] = useState(""),
    [comment, setComment] = useState(""),
    [share, setShare] = useState(""),
    [note, setNote] = useState("");
  const base = "/" + r.id;
  async function run(fn: () => Promise<void>) {
    setNote("");
    try {
      await fn();
    } catch (e) {
      setNote((e as Error).message);
    }
  }
  function change(data: object) {
    return run(async () => {
      const result = await api<{ syncFailures: string[] }>(base, "PATCH", data);
      if (result.syncFailures.length)
        setNote(
          "Saved locally. Sync failed for " + result.syncFailures.join(", "),
        );
      await refresh?.();
      setComment("");
    });
  }
  const [pr, setPr] = useState("");
  const open = (name: string) => {
    show(name);
    setNote("");
  };
  return (
    <>
      <div className="detailHeading">
        <div className="headline">
          <h1>{r.title}</h1>
          <div className="meta">
            <b>{r.id}</b>
            <i />
            <Clock size={14} />
            {age(r.createdAt)} ago
            <i />
            <Monitor size={15} />
            {r.context.viewport.width} × {r.context.viewport.height}
            {r.mode === "demo" && (
              <>
                <i />
                Demo
              </>
            )}
            {r.count > 1 && (
              <>
                <i />
                {r.count} occurrences
              </>
            )}
          </div>
        </div>
        <div className="actions">
          {refresh ? (
            <>
              <StatusControl
                value={r.state}
                change={(state) => change({ state })}
              />
              <button className="btn" onClick={() => open("Share report")}>
                <Share2 size={16} />
                Share
              </button>
            </>
          ) : (
            <Status state={r.state} />
          )}
          <button className="btn primary" onClick={() => open("AI brief")}>
            <Sparkles size={16} />
            AI brief
          </button>
          {refresh && (
            <button
              title="Report details and discussion"
              className="more"
              onClick={() => open("Report details")}
            >
              <MoreHorizontal size={19} />
            </button>
          )}
        </div>
      </div>
      {note && !modal && <p role="alert">{note}</p>}
      <Replay report={r} />
      {modal && (
        <Modal title={modal} close={() => open("")} wide={modal === "AI brief"}>
          {note && <p role="status">{note}</p>}
          {modal === "AI brief" && <Brief r={r} />}
          {modal === "Share report" && (
            <>
              <p>
                Anyone with this unlisted link can view the recording, telemetry
                and comments without signing in.
              </p>
              {!share ? (
                <button
                  className="btn primary"
                  onClick={() =>
                    run(async () => {
                      const data = await api<{ path: string }>(
                        base + "/share",
                        "POST",
                      );
                      setShare(location.origin + data.path);
                    })
                  }
                >
                  <Link2 size={16} />
                  Create share link
                </button>
              ) : (
                ["", ".md", ".json"].map((s) => (
                  <div className="shareRow" key={s}>
                    <a rel="noreferrer" target="_blank" href={share + s}>
                      {s
                        ? s === ".md"
                          ? "Markdown brief"
                          : "JSON manifest"
                        : "View report"}
                      <ExternalLink size={14} />
                    </a>
                    <CopyButton value={share + s} label="Copy link" />
                  </div>
                ))
              )}
              <hr />
              <button
                className="danger"
                onClick={() =>
                  run(async () => {
                    await api(base + "/share", "DELETE");
                    setShare("");
                    setNote("All links for this report were revoked.");
                  })
                }
              >
                Revoke all links for this report
              </button>
            </>
          )}
          {modal === "Report details" && (
            <>
              <p>{r.description || "No description"}</p>
              <h3>
                <Puzzle size={16} />
                Integrations
              </h3>
              {r.integrations.map((p) => (
                <div className="shareRow" key={p.provider}>
                  <span>
                    {
                      (
                        {
                          github: "GitHub Issues",
                          linear: "Linear",
                          jira: "Jira",
                          slack: "Slack",
                        } as Record<string, string>
                      )[p.provider]
                    }
                  </span>
                  {p.configured ? (
                    <button
                      className="btn"
                      onClick={() =>
                        run(async () => {
                          await api(base + "/sync/" + p.provider, "POST");
                          await refresh?.();
                          setNote("Sync complete");
                        })
                      }
                    >
                      {r.links.some((l) => l.provider === p.provider)
                        ? "Sync again"
                        : "Sync"}
                    </button>
                  ) : (
                    <small>Not configured</small>
                  )}
                </div>
              ))}
              <h3>
                <FileCode2 size={16} />
                Pull requests
              </h3>
              {r.pullRequests.map((url, i) => (
                <p key={i}>
                  <a target="_blank" rel="noreferrer" href={url}>
                    {url}
                  </a>
                </p>
              ))}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void change({ pr }).then(() => setPr(""));
                }}
              >
                <input
                  value={pr}
                  onChange={(e) => setPr(e.target.value)}
                  placeholder="Pull request URL"
                  type="url"
                  required
                />
                <button className="btn">Link</button>
              </form>
              <h3>
                <MessageSquare size={16} />
                Comments
              </h3>
              {r.comments.map((c, i) => (
                <p key={i}>
                  {c.body} · {age(c.at)}
                </p>
              ))}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void change({ comment });
                }}
              >
                <input
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  placeholder="Add a comment"
                  required
                />
                <button className="btn primary">Post</button>
              </form>
            </>
          )}
        </Modal>
      )}
    </>
  );
}
