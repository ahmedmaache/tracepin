import { useEffect, useState, useRef } from "react";
import {
  ArrowRight,
  ChevronDown,
  Columns3,
  Inbox,
  Menu,
  PanelLeft,
  Plus,
  Search,
  SlidersHorizontal,
  Store,
  X,
} from "lucide-react";
import type { State } from "@tracepin/capture-core";
import { Logo, Modal, ReportDetail, Status, StatusControl } from "../dashboard";
import { api, age, names, states, type Detail, type Summary } from "../model";
export default function Home() {
  const [reports, setReports] = useState<Summary[]>([]),
    [id, select] = useState(""),
    [report, setReport] = useState<Detail | null>(null);
  const [board, setBoard] = useState(false),
    [filter, setFilter] = useState(""),
    [query, setQuery] = useState(""),
    [project, setProject] = useState(""),
    [error, setError] = useState(""),
    [loaded, setLoaded] = useState(false);
  const [help, setHelp] = useState(false),
    [menu, setMenu] = useState(false),
    [collapsed, collapse] = useState(false);
  const search = useRef<HTMLInputElement>(null);
  async function list() {
    const rows = await api<Summary[]>();
    setReports(rows);
    setLoaded(true);
    return rows;
  }
  const fail = (e: Error) => setError(e.message);
  useEffect(() => {
    list()
      .then((rows) => {
        select(
          rows.find((r) => r.id === location.hash.slice(1))?.id ??
            rows[0]?.id ??
            "",
        );
      })
      .catch(fail);
    const hotkey = (e: KeyboardEvent) => {
      if (e.key === "/" && !(e.target instanceof HTMLInputElement)) {
        e.preventDefault();
        search.current?.focus();
      }
    };
    window.addEventListener("keydown", hotkey);
    const sent = (e: Event) => {
      const id = (e as CustomEvent<string>).detail;
      if (/^TP-[A-Z0-9]+$/.test(id))
        list()
          .then(() => open(id))
          .catch(fail);
    };
    window.addEventListener("tracepin:submitted", sent);
    const timer = setInterval(() => {
      if (!document.hidden) void list().catch(fail);
    }, 30000);
    return () => {
      window.removeEventListener("tracepin:submitted", sent);
      clearInterval(timer);
      window.removeEventListener("keydown", hotkey);
    };
  }, []);
  useEffect(() => {
    let active = true;
    setReport(null);
    if (id)
      api<Detail>("/" + id)
        .then((value) => {
          if (active) setReport(value);
        })
        .catch(fail);
    return () => {
      active = false;
    };
  }, [id]);
  const projects = [...new Set(reports.map((r) => r.project))];
  const rows = reports.filter(
    (r) =>
      (!project || r.project === project) &&
      (board || !filter || r.state === filter) &&
      [r.title, r.id, r.route, r.errorType]
        .join(" ")
        .toLowerCase()
        .includes(query.toLowerCase().trim()),
  );
  function open(id: string) {
    select(id);
    setBoard(false);
    setMenu(false);
    history.replaceState(null, "", "#" + id);
  }
  async function refresh() {
    await list();
    if (id) setReport(await api<Detail>("/" + id));
  }
  async function move(id: string, state: State) {
    try {
      await api("/" + id, "PATCH", { state });
      await refresh();
    } catch (e) {
      fail(e as Error);
    }
  }
  const searchField = (
    <label className="search">
      <Search size={16} />
      <input
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search reports"
        aria-label="Search reports"
        ref={search}
      />
      {query ? (
        <button onClick={() => setQuery("")}>
          <X size={15} />
        </button>
      ) : (
        <kbd>/</kbd>
      )}
    </label>
  );
  return (
    <div className="app">
      <header className="top">
        <button
          title="Show reports"
          className="mobile"
          onClick={() => {
            setBoard(false);
            setMenu(!menu);
          }}
        >
          <Menu size={22} />
        </button>
        <Logo />
        <div className="project">
          <span className="projectIcon">
            <Store size={15} />
          </span>
          {(project || (projects.length === 1 ? projects[0] : "")) === "demo"
            ? "Forma Store"
            : project || "All projects"}
          <ChevronDown size={14} />
          <select
            aria-label="Project"
            value={project}
            onChange={(e) => {
              const p = e.target.value;
              setProject(p);
              const nextId =
                reports.find((r) => !p || r.project === p)?.id ?? "";
              if (board) {
                select(nextId);
                history.replaceState(null, "", nextId ? "#" + nextId : "#");
              } else open(nextId);
            }}
          >
            <option value="">All projects</option>
            {projects.map((p) => (
              <option value={p} key={p}>
                {p === "demo" ? "Forma Store" : p}
              </option>
            ))}
          </select>
        </div>
        <nav>
          <button
            className={!board ? "active" : ""}
            onClick={() => {
              setBoard(false);
              setMenu(false);
            }}
          >
            <Inbox size={17} />
            Reports
          </button>
          <button
            className={board ? "active" : ""}
            onClick={() => {
              setBoard(true);
              setMenu(false);
            }}
          >
            <Columns3 size={16} />
            Board
          </button>
        </nav>
        <div className="grow" />
        <button className="btn new" onClick={() => setHelp(true)}>
          <Plus size={17} />
          New report
        </button>
        <span className="avatar" title="Workspace owner">
          JD
        </span>
      </header>
      {error && (
        <button
          className="errorBar"
          onClick={() => {
            setError("");
            void refresh().catch(fail);
          }}
        >
          {error} · Retry
        </button>
      )}
      {board ? (
        <main className="board">
          <div className="line">
            <h1>Triage board</h1>
            {searchField}
          </div>
          <div className="lanes">
            {states.map((state) => (
              <section
                key={state}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  const id = e.dataTransfer.getData("text/plain");
                  if (reports.some((r) => r.id === id)) void move(id, state);
                }}
              >
                <div className="laneTitle">
                  <Status state={state} />
                  <span className="count">
                    {rows.filter((r) => r.state === state).length}
                  </span>
                </div>
                {rows
                  .filter((r) => r.state === state)
                  .map((r) => (
                    <article
                      draggable
                      onDragStart={(e) =>
                        e.dataTransfer.setData("text/plain", r.id)
                      }
                      key={r.id}
                      className="card"
                    >
                      <button onClick={() => open(r.id)}>
                        <small>
                          {r.id} · {age(r.createdAt)}
                        </small>
                        <strong>{r.title}</strong>
                        <small>{r.route}</small>
                      </button>
                      <div className="line">
                        <StatusControl
                          value={state}
                          change={(s) => move(r.id, s)}
                        />
                        <button title="Open report" onClick={() => open(r.id)}>
                          <ArrowRight size={16} />
                        </button>
                      </div>
                    </article>
                  ))}
              </section>
            ))}
          </div>
        </main>
      ) : (
        <div className={"workspace " + (collapsed ? "collapsed" : "")}>
          {menu && (
            <button
              aria-label="Close list"
              className="shade mobile"
              onClick={() => setMenu(false)}
            />
          )}
          <aside className={menu ? "show" : ""}>
            <div className="sideHead">
              <div className="line">
                <h2>Reports</h2>
                <span className="count">{rows.length}</span>
                <div className="grow" />
                <label
                  className={"filter " + (filter ? "active" : "")}
                  title="Filter by status"
                >
                  <SlidersHorizontal size={17} />
                  <select
                    aria-label="Filter reports by status"
                    value={filter}
                    onChange={(e) => setFilter(e.target.value)}
                  >
                    <option value="">All statuses</option>
                    {states.map((s) => (
                      <option key={s} value={s}>
                        {names[s]}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {searchField}
              {filter && (
                <button className="filterTag" onClick={() => setFilter("")}>
                  {names[filter as State]}
                  <X size={14} />
                </button>
              )}
            </div>
            <div className="issues">
              {rows.map((r) => (
                <button
                  onClick={() => open(r.id)}
                  className={"issue " + (r.id === id ? "chosen" : "")}
                  key={r.id}
                >
                  <div>
                    <b>{r.id}</b>
                    <span>{age(r.createdAt)}</span>
                  </div>
                  <strong>{r.title}</strong>
                  <Status state={r.state} />
                </button>
              ))}
              {!rows.length && loaded && (
                <div className="empty">No matching reports</div>
              )}
            </div>
            <button className="collapse" onClick={() => collapse(true)}>
              <PanelLeft size={16} />
              Collapse sidebar
            </button>
          </aside>
          <main className="content">
            {collapsed && (
              <button className="expand" onClick={() => collapse(false)}>
                <PanelLeft size={16} />
                Show reports
              </button>
            )}
            <div className="reading">
              {report ? (
                <ReportDetail
                  key={report.id}
                  report={report}
                  refresh={refresh}
                />
              ) : (
                <div className="empty">
                  {loaded && !id ? "No reports yet" : "Loading report…"}
                </div>
              )}
            </div>
          </main>
        </div>
      )}
      {help && (
        <Modal title="New report" close={() => setHelp(false)}>
          <h3>Capture this page</h3>
          <p>
            Open the feedback widget, select an element and describe the
            problem. Your report will appear here.
          </p>
          <button
            className="btn primary"
            onClick={() => {
              setHelp(false);
              const script = document.createElement("script");
              script.src = "/widget.js";
              script.dataset.project = project || "demo";
              script.dataset.api = location.origin;
              script.onload = () => {
                const el = document.querySelector("[data-tracepin]");
                (
                  el?.shadowRoot?.querySelector("#toggle") as HTMLButtonElement
                )?.click();
              };
              if (!document.querySelector("[data-tracepin]"))
                document.body.append(script);
              else script.onload?.(new Event("load"));
            }}
          >
            Select an element
          </button>
          <hr />
          <h3>Capture another site</h3>
          <p>
            Add the widget to a configured site, or start Instant Replay with
            the unpacked Tracepin extension.
          </p>
          <pre>
            {'<script src="' +
              location.origin +
              '/widget.js" data-project="' +
              (project || "demo") +
              '"></script>'}
          </pre>
        </Modal>
      )}
    </div>
  );
}
