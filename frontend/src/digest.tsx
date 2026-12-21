import { useEffect, useMemo, useRef, useState } from "react";
import {
  LayoutDashboard,
  History,
  ShieldCheck,
  Plus,
  Search,
  ChevronDown,
  ChevronRight,
  Clock3,
  AlertCircle,
  Users,
  Upload,
  FileText,
  X,
  LoaderCircle,
  Copy,
  CheckCheck,
  RefreshCw,
  Trash2,
  Layers3,
  TriangleAlert,
  Code2,
  SlidersHorizontal,
  Inbox,
} from "lucide-react";
import sampleFile from "../../data/sample-updates.txt?raw";
import type { AppConfig, Batch, ProviderStatus, Status, StoredRow } from "./types";
const SAMPLE = sampleFile.trimEnd();
// The one mapping from domain state to house status role; everything coloured derives from it.
const ROLE: Record<Status, "done" | "stuck" | "fresh"> = {
  "on track": "done",
  blocked: "stuck",
  absent: "fresh",
};
const STATUS_ORDER: Status[] = ["on track", "blocked", "absent"];
const PROVIDER_STATUS: Record<ProviderStatus, string> = {
  ready: "Ready",
  rate_limited: "Quota reached",
  missing_key: "Key needed",
  unconfirmed: "Free tier not confirmed",
  model_not_allowed: "Model not allowed",
  missing_model: "Model needed",
  paid_disabled: "Turned off",
};
const BILLING: Record<Batch["billing"], string> = {
  demo: "No LLM call",
  "free-tier": "Free tier",
  paid: "Paid",
  unknown: "Imported",
};
type Tab = "digest" | "history" | "about";
const today = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Johannesburg",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
const prettyDate = (s: string) =>
  new Date(`${s}T12:00:00Z`).toLocaleDateString("en-ZA", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Africa/Johannesburg",
  });
const money = (v: number | null) =>
  v === null ? "Not calculated" : v === 0 ? "$0.00" : `$${v.toFixed(6)}`;
const sentence = (s: string) => s[0].toUpperCase() + s.slice(1);
const initials = (s: string) =>
  s
    .split(/\s+/)
    .slice(0, 2)
    .map((x) => x[0])
    .join("")
    .toUpperCase();
async function api<T>(url: string, options?: RequestInit): Promise<T> {
  const r = await fetch(url, {
    ...options,
    headers: { "Content-Type": "application/json", ...options?.headers },
  });
  const d = (await r.json().catch(() => ({}))) as T & { error?: string };
  if (!r.ok) throw new Error(d.error ?? `The server could not answer (HTTP ${r.status}). Try again.`);
  return d;
}
function Empty({
  title,
  body,
  children,
}: {
  title: string;
  body: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="empty">
      <div className="empty-icon">
        <Inbox size={30} />
      </div>
      <h2>{title}</h2>
      <p>{body}</p>
      {children}
    </div>
  );
}
function Pill({ status }: { status: Status }) {
  return (
    <span className="pill" data-status={ROLE[status]}>
      <span className="pill-dot" />
      {sentence(status)}
    </span>
  );
}
function Battery({ rows, summary = false }: { rows: StoredRow[]; summary?: boolean }) {
  const parts = STATUS_ORDER.map((status) => ({
    status,
    n: rows.filter((r) => r.data?.status === status).length,
  })).filter((p) => p.n);
  return (
    <div
      className={`battery${summary ? " is-summary" : ""}`}
      role="img"
      aria-label={parts.map((p) => `${p.n} ${p.status}`).join(", ")}
    >
      {parts.map((p) => (
        <span key={p.status} data-status={ROLE[p.status]} style={{ flex: p.n }} />
      ))}
    </div>
  );
}
function Row({ row }: { row: StoredRow }) {
  const [open, setOpen] = useState(false),
    r = row.data;
  if (!r) return null;
  return (
    <article className="contractor">
      <div className="contractor-top">
        <span className="avatar" aria-hidden="true">
          {initials(r.contractor)}
        </span>
        <div className="person">
          <h3>{r.contractor}</h3>
          <span>
            {r.hours === null ? "Hours not stated" : `${r.hours} hours logged`}
          </span>
        </div>
        <Pill status={r.status} />
        <button
          className="icon-btn row-detail"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          aria-label={`${open ? "Hide" : "Inspect"} ${r.contractor}'s source and JSON`}
        >
          {open ? <ChevronDown size={17} /> : <ChevronRight size={17} />}
        </button>
      </div>
      <div className="row-content">
        {r.tasks_done.length ? (
          <p className="tasks">{r.tasks_done.join(" · ")}</p>
        ) : (
          <p className="muted">No completed work reported.</p>
        )}
        {r.blockers.map((b) => (
          <div className="blocker" key={b}>
            <span className="blocker-marker" />
            <span>{b}</span>
          </div>
        ))}
        {(row.repeated.length > 0 || row.reported_days) && (
          <div className={`repeat-note${row.repeated.length ? " is-late" : ""}`}>
            <History size={13} />
            {row.repeated.length
              ? `${row.repeated.length} blocker${row.repeated.length === 1 ? "" : "s"} also seen on an earlier report date`
              : `Day ${row.reported_days} · persistence reported in source`}
          </div>
        )}
        {row.injection_warning && (
          <div className="source-note">
            <ShieldCheck size={13} />
            Embedded instruction detected · review extracted facts
          </div>
        )}
      </div>
      {open && (
        <div className="inspection">
          <div className="eyebrow">Original update</div>
          <p>{row.raw}</p>
          <div className="eyebrow">
            <Code2 size={13} />
            Validated JSON
          </div>
          <pre>{JSON.stringify(r, null, 2)}</pre>
          <span className="muted">
            {row.attempts.length
              ? `${row.attempts.length} extraction attempt${row.attempts.length === 1 ? "" : "s"}`
              : "Sample fixture · no LLM call"}
          </span>
        </div>
      )}
    </article>
  );
}
function ClientCard({
  client,
  color,
  rows,
  batchId,
  notice,
}: {
  client: string;
  color: number;
  rows: StoredRow[];
  batchId: string;
  notice: (s: string) => void;
}) {
  const [summary, setSummary] = useState(""),
    [busy, setBusy] = useState(false),
    [copied, setCopied] = useState(false),
    [error, setError] = useState("");
  const blocked = rows.filter((r) => r.data?.status === "blocked").length,
    hours = rows.reduce((a, r) => a + (r.data?.hours ?? 0), 0);
  async function generate() {
    setBusy(true);
    setError("");
    try {
      const d = await api<{ summary: string }>(
        `/api/batches/${batchId}/summary`,
        { method: "POST", body: JSON.stringify({ client }) },
      );
      setSummary(d.summary);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(summary);
      setCopied(true);
      notice("Client summary copied");
    } catch {
      notice("Clipboard unavailable. Select the paragraph to copy it.");
    }
  }
  return (
    <section className="client-card" data-group={color}>
      <div className="client-heading">
        <span className="disc" />
        <div className="client-name">
          <h2>{client}</h2>
          <p>
            {rows.length} contractor{rows.length === 1 ? "" : "s"} · {hours} known hours
          </p>
        </div>
        {blocked > 0 && (
          <span className="needs-attention">{blocked} blocked</span>
        )}
        <Battery rows={rows} />
        <button
          className="summary-btn"
          onClick={generate}
          disabled={busy}
          aria-label={`Generate summary for ${client}`}
        >
          {busy ? (
            <LoaderCircle size={15} className="spin" />
          ) : (
            <FileText size={15} />
          )}
          <span>Client summary</span>
        </button>
      </div>
      {error && (
        <p className="inline-error" role="alert">
          {error}
        </p>
      )}
      {summary && (
        <div className="client-summary">
          <div className="summary-label">
            <span>
              <FileText size={14} />
              Client update draft
            </span>
            <button onClick={copy} className="text-button">
              {copied ? <CheckCheck size={14} /> : <Copy size={14} />}{" "}
              {copied ? "Copied" : "Copy"}
            </button>
            <button
              onClick={() => setSummary("")}
              className="icon-btn"
              aria-label="Close summary"
            >
              <X size={15} />
            </button>
          </div>
          <p>{summary}</p>
          <small>Prepared from validated records. Review before sharing.</small>
        </div>
      )}
      {rows.map((r) => (
        <Row key={r.id} row={r} />
      ))}
    </section>
  );
}
function NewBatch({
  config,
  onClose,
  onCreated,
  notice,
  initialSample,
}: {
  config: AppConfig | null;
  onClose: () => void;
  onCreated: (b: Batch) => void;
  notice: (s: string) => void;
  initialSample: boolean;
}) {
  const [text, setText] = useState(initialSample ? SAMPLE : ""),
    [format, setFormat] = useState<"text" | "csv">("text"),
    [mode, setMode] = useState<"demo" | "live">(
      initialSample ? "demo" : "live",
    ),
    [provider, setProvider] = useState(config?.active_provider ?? "gemini"),
    [model, setModel] = useState(""),
    [date, setDate] = useState(today()),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [filename, setFilename] = useState("");
  const key = useRef(crypto.randomUUID()),
    box = useRef<HTMLTextAreaElement>(null),
    file = useRef<HTMLInputElement>(null),
    dialog = useRef<HTMLDivElement>(null);
  const selected = config?.providers.find((p) => p.id === provider);
  const lineCount = text.split(/\r?\n/).filter(Boolean).length;
  useEffect(() => {
    const previous = document.activeElement;
    const old = document.body.style.overflow;
    box.current?.focus();
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = old;
      if (previous instanceof HTMLElement) previous.focus();
    };
  }, []);
  useEffect(() => {
    function trap(e: KeyboardEvent) {
      if (e.key === "Escape" && !busy) onClose();
      if (e.key === "Tab") {
        const items = dialog.current?.querySelectorAll<HTMLElement>(
          "button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href]",
        );
        if (!items?.length) return;
        const first = items[0],
          last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    }
    document.addEventListener("keydown", trap);
    return () => document.removeEventListener("keydown", trap);
  }, [busy, onClose]);
  async function upload(f: File) {
    if (!/\.(txt|csv)$/i.test(f.name)) {
      setError("Choose a .txt or .csv file");
      return;
    }
    if (f.size > 90_000) {
      setError("Choose a file smaller than 90 KB");
      return;
    }
    try {
      setText(
        new TextDecoder("utf-8", { fatal: true }).decode(await f.arrayBuffer()),
      );
      setFormat(f.name.toLowerCase().endsWith(".csv") ? "csv" : "text");
      setFilename(f.name);
      setError("");
      key.current = crypto.randomUUID();
    } catch {
      setError("The file must use UTF-8 text encoding");
    }
  }
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const b = await api<Batch>("/api/batches", {
        method: "POST",
        body: JSON.stringify({
          text,
          format,
          mode,
          provider,
          model: mode === "live" ? model || selected?.model : undefined,
          report_date: date,
          request_key: key.current,
        }),
      });
      onCreated(b);
      notice(
        `${b.valid_count} update${b.valid_count === 1 ? "" : "s"} saved${b.failed_count ? `, ${b.failed_count} to review` : ""}`,
      );
    } catch (e) {
      setError(
        e instanceof TypeError
          ? "The connection dropped before the result arrived. Rows already processed are saved. Choose Create digest again to open the same batch; it will not be processed twice."
          : (e as Error).message,
      );
    } finally {
      setBusy(false);
    }
  }
  function edit(value: string) {
    setText(value);
    setFilename("");
    // Replacing an uploaded CSV with plain lines switches back to one update per line.
    if (!/^[^\n]*eod update/i.test(value)) setFormat("text");
    key.current = crypto.randomUUID();
  }
  function sample() {
    setText(SAMPLE);
    setFormat("text");
    setMode("demo");
    setFilename("");
    setError("");
    key.current = crypto.randomUUID();
  }
  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div
        className="modal"
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="new-title"
      >
        <form onSubmit={submit}>
          <div className="modal-head">
            <div>
              <div className="eyebrow">A clear end to the workday</div>
              <h2 id="new-title">Create a new digest</h2>
              <p>Bring your team's updates into one view.</p>
            </div>
            <button
              type="button"
              className="icon-btn"
              disabled={busy}
              onClick={onClose}
              aria-label="Close new batch"
            >
              <X size={22} />
            </button>
          </div>
          <div className="modal-body">
            <div className="form-two">
              <label>
                Report date
                <input
                  type="date"
                  value={date}
                  onChange={(e) => {
                    setDate(e.target.value);
                    key.current = crypto.randomUUID();
                  }}
                  required
                  disabled={busy}
                />
              </label>
              <label>
                Extraction mode
                <select
                  value={mode}
                  onChange={(e) => {
                    setMode(e.target.value as "live" | "demo");
                    key.current = crypto.randomUUID();
                  }}
                  disabled={busy}
                >
                  <option value="live">Live LLM extraction</option>
                  <option value="demo">Sample demo · no LLM calls</option>
                </select>
              </label>
            </div>
            {mode === "live" && (
              <div className="form-two">
                <label>
                  LLM provider
                  <select
                    disabled={busy}
                    value={provider}
                    onChange={(e) => {
                      setProvider(e.target.value);
                      setModel("");
                      key.current = crypto.randomUUID();
                    }}
                  >
                    {config?.providers.map((p) => (
                      <option key={p.id} value={p.id} disabled={p.status === "paid_disabled"}>
                        {p.label} — {p.paid ? "paid" : "free tier"}
                        {p.status === "ready" ? "" : ` · ${PROVIDER_STATUS[p.status].toLowerCase()}`}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Model
                  <select
                    disabled={busy || !selected?.models.length}
                    value={model || selected?.model}
                    onChange={(e) => {
                      setModel(e.target.value);
                      key.current = crypto.randomUUID();
                    }}
                  >
                    {selected?.models.length ? (
                      selected.models.map((m) => <option key={m}>{m}</option>)
                    ) : (
                      <option>None configured</option>
                    )}
                  </select>
                </label>
              </div>
            )}
            {mode === "live" && (
              <div className="notice">
                {selected?.status === "ready" ? <ShieldCheck size={17} /> : <AlertCircle size={17} />}
                <span>
                  {selected?.status !== "ready"
                    ? (selected?.note ?? "Provider settings have not loaded. Close this and try again.")
                    : selected.paid
                      ? "Paid provider: this batch is billed to the configured account. Keys stay on the server."
                      : "Free tier, as confirmed by the server operator. Google may use free-tier inputs to improve its products."}
                  {!selected?.configured && " You can try the six original samples below."}
                </span>
              </div>
            )}
            {mode === "demo" && (
              <div className="notice">
                <Layers3 size={17} />
                <span>
                  Sample mode uses fixed expected results for the six supplied
                  rows. It does not test an LLM.
                </span>
              </div>
            )}
            <div className="field-heading">
              <label htmlFor="updates">EOD updates</label>
              <button
                type="button"
                className="text-button"
                disabled={busy}
                onClick={sample}
              >
                Load original sample
              </button>
            </div>
            <textarea
              id="updates"
              ref={box}
              placeholder="Paste one contractor update per line…"
              value={text}
              onChange={(e) => edit(e.target.value)}
              disabled={busy}
              required
            />
            <div className="text-meta">
              <span>
                {filename || "One update per line · up to 50 updates"}
              </span>
              <span>
                {format === "csv"
                  ? "CSV import"
                  : `${lineCount} ${lineCount === 1 ? "row" : "rows"}`}
              </span>
            </div>
            <div className="upload-strip">
              <Upload size={18} />
              <span>
                Or upload a TXT or CSV file{" "}
                <small>UTF-8 · CSV column: EOD update</small>
              </span>
              <button
                type="button"
                className="secondary"
                onClick={() => file.current?.click()}
                disabled={busy}
              >
                Choose file
              </button>
              <input
                type="file"
                hidden
                ref={file}
                accept=".txt,.csv,text/plain,text/csv"
                onChange={(e) => {
                  if (e.target.files?.[0]) void upload(e.target.files[0]);
                  e.target.value = "";
                }}
              />
            </div>
            {error && (
              <div className="notice error" role="alert">
                <AlertCircle size={18} />
                {error}
              </div>
            )}
          </div>
          <div className="modal-foot">
            <span>
              <ShieldCheck size={16} />
              Private to your account
            </span>
            <button
              type="submit"
              className="primary"
              disabled={
                busy ||
                !text.trim() ||
                (mode === "live" && !selected?.configured)
              }
            >
              {busy ? (
                <>
                  <LoaderCircle size={17} className="spin" />
                  Processing updates…
                </>
              ) : (
                <>
                  <Layers3 size={17} />
                  Create digest
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
export default function Digest() {
  const [tab, setTab] = useState<Tab>("digest"),
    [batches, setBatches] = useState<Batch[]>([]),
    [batch, setBatch] = useState<Batch | null>(null),
    [config, setConfig] = useState<AppConfig | null>(null),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [filter, setFilter] = useState("all"),
    [search, setSearch] = useState(""),
    [modal, setModal] = useState(false),
    [initialSample, setInitialSample] = useState(false),
    [toast, setToast] = useState(""),
    [refreshing, setRefreshing] = useState(false),
    [deleteId, setDeleteId] = useState<string | null>(null),
    [deleting, setDeleting] = useState(false);
  const notice = (s: string) => {
    setToast(s);
  };
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(""), 4500);
    return () => clearTimeout(timer);
  }, [toast]);
  async function load() {
    setError("");
    try {
      const [c, h] = await Promise.all([
        api<AppConfig>("/api/config"),
        api<{ batches: Batch[] }>("/api/batches"),
      ]);
      setConfig(c);
      setBatches(h.batches);
      const selected = new URLSearchParams(window.location.search).get("batch");
      // A saved link can point to a deleted batch; say so, but still open the newest one.
      const opened = selected !== null && (await selectBatch(selected, false));
      if (!opened && h.batches[0]) await selectBatch(h.batches[0].id, false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    void load();
  }, []);
  async function selectBatch(id: string, changeTab = true) {
    setRefreshing(true);
    try {
      const b = await api<Batch>(`/api/batches/${id}`);
      setBatch(b);
      setSearch("");
      setFilter("all");
      if (changeTab) setTab("digest");
      const u = new URL(window.location.href);
      u.searchParams.set("batch", id);
      window.history.replaceState({}, "", u);
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setRefreshing(false);
    }
  }
  function open(sample = false) {
    setInitialSample(sample);
    setModal(true);
  }
  async function created(b: Batch) {
    setBatch(b);
    setModal(false);
    setTab("digest");
    setFilter("all");
    setSearch("");
    setError("");
    const u = new URL(window.location.href);
    u.searchParams.set("batch", b.id);
    window.history.replaceState({}, "", u);
    try {
      const h = await api<{ batches: Batch[] }>("/api/batches");
      setBatches(h.batches);
    } catch {
      notice("Digest saved. Refresh to update batch history.");
    }
  }
  async function remove() {
    if (!deleteId) return;
    setDeleting(true);
    try {
      await api(`/api/batches/${deleteId}`, { method: "DELETE" });
      const remaining = batches.filter((b) => b.id !== deleteId);
      setBatches(remaining);
      if (batch?.id === deleteId) {
        setBatch(null);
        if (remaining[0]) await selectBatch(remaining[0].id, false);
        else {
          const u = new URL(window.location.href);
          u.searchParams.delete("batch");
          window.history.replaceState({}, "", u);
        }
      }
      setDeleteId(null);
      notice("Batch and its source updates deleted");
    } catch (e) {
      notice((e as Error).message);
    } finally {
      setDeleting(false);
    }
  }
  const rows = batch?.rows ?? [],
    valid = rows.filter((r) => r.data),
    blocked = valid.filter((r) => r.data?.status === "blocked"),
    absent = valid.filter((r) => r.data?.status === "absent"),
    ontrack = valid.filter((r) => r.data?.status === "on track"),
    hours = valid.reduce((a, r) => a + (r.data?.hours ?? 0), 0),
    unknown = valid.filter((r) => r.data?.hours === null).length,
    clients = new Set(valid.map((r) => r.data!.client)).size;
  const groups = useMemo(() => {
    const g = new Map<string, StoredRow[]>();
    for (const row of batch?.rows ?? []) {
      const r = row.data;
      if (
        !r ||
        (filter !== "all" && r.status !== filter) ||
        (search &&
          !`${r.contractor} ${r.client} ${r.blockers.join(" ")} ${r.tasks_done.join(" ")}`
            .toLowerCase()
            .includes(search.toLowerCase()))
      )
        continue;
      const group = g.get(r.client) ?? [];
      group.push(row);
      g.set(r.client, group);
    }
    return [...g]
      .map(([name, records]) => ({
        name,
        records: records.sort(
          (a, b) =>
            Number(b.data?.status === "blocked") -
              Number(a.data?.status === "blocked") || a.position - b.position,
        ),
      }))
      .sort(
        (a, b) =>
          Number(b.records.some((r) => r.data?.status === "blocked")) -
            Number(a.records.some((r) => r.data?.status === "blocked")) ||
          a.name.localeCompare(b.name),
      );
  }, [batch, filter, search]);
  const groupColor = useMemo(() => {
    const names = (batch?.rows ?? []).flatMap((r) => (r.data ? [r.data.client] : []));
    return new Map([...new Set(names)].sort().map((name, i) => [name, (i % 5) + 1]));
  }, [batch]);
  const providerLabel = (id: string) =>
    config?.providers.find((p) => p.id === id)?.label ?? id;
  const label =
    tab === "digest"
      ? "Daily digest"
      : tab === "history"
        ? "Batch history"
        : "How it works";
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a href="/" className="brand" aria-label="ReWorks home">
          <span className="brand-mark">
            r<span>:</span>
          </span>
          <span>
            reworks<span className="brand-fullstop">.</span>
          </span>
        </a>
        <div className="workspace">
          <span className="workspace-logo">R</span>
          <div>
            ReWorks workspace<small>Account management</small>
          </div>
          <ChevronDown size={15} />
        </div>
                <nav aria-label="Main navigation">
          <button
            className={tab === "digest" ? "active" : ""}
            onClick={() => setTab("digest")}
          >
            <LayoutDashboard size={19} />
            Daily digest
            <span className="nav-count">{batch?.row_count ?? 0}</span>
          </button>
          <button
            className={tab === "history" ? "active" : ""}
            onClick={() => setTab("history")}
          >
            <History size={19} />
            Batch history
            {batches.length > 0 && (
              <span className="nav-count">{batches.length}</span>
            )}
          </button>
          <button
            className={tab === "about" ? "active" : ""}
            onClick={() => setTab("about")}
          >
            <ShieldCheck size={19} />
            How it works
          </button>
        </nav>
        <div className="side-bottom">
          <div className="side-tip">
            <span className="tip-icon">
              <Layers3 size={20} />
            </span>
            <strong>
              Less reading.
              <br />
              More clarity.
            </strong>
            <p>
              Your team's workday,
              <br />
              ready for the next step.
            </p>
          </div>
          <div className="account">
            <span className="account-avatar">AM</span>
            <div>
              Account manager<small>Private workspace</small>
            </div>
            <ShieldCheck size={16} />
          </div>
        </div>
      </aside>
      <div className="main-shell">
        <main>
          <div className="page-heading">
            <div>
              <h1>{label}</h1>
              <p>
                {tab === "digest"
                  ? batch && valid.length
                    ? `${blocked.length} of ${valid.length} contractor${valid.length === 1 ? "" : "s"} ${blocked.length === 1 ? "is" : "are"} blocked across ${clients} client${clients === 1 ? "" : "s"}.${batch.failed_count ? ` ${batch.failed_count} to review.` : ""}`
                    : "The work that moved forward. The things that need you."
                  : tab === "history"
                    ? "Every import, with its results and usage in one place."
                    : "A small tool with clear boundaries."}
              </p>
            </div>
            <button
              className={(tab === "digest" && !batch) || (tab === "history" && !batches.length) ? "secondary" : "primary"}
              onClick={() => open()}
            >
              <Plus size={18} />
              New batch
            </button>
          </div>
          {error && (
            <div className="notice error" role="alert">
              <AlertCircle size={19} />
              <span>{error}</span>
              <button className="text-button" onClick={() => void load()}>
                Try again
              </button>
            </div>
          )}
          {loading ? (
            <div className="loading">
              <LoaderCircle size={28} className="spin" />
              <p>Opening your workspace…</p>
            </div>
          ) : tab === "about" ? (
            <div className="about-grid">
              <section className="panel about-panel">
                <div className="panel-kicker">From update to action</div>
                <h2>One clear view of the day.</h2>
                <ol>
                  <li>
                    <strong>Bring your updates</strong>
                    <p>
                      Paste one per line or upload TXT/CSV. Choose the report
                      date.
                    </p>
                  </li>
                  <li>
                    <strong>Extract and validate</strong>
                    <p>
                      Each live row is sent independently to your selected LLM.
                      Strict validation retries once, then flags failures.
                    </p>
                  </li>
                  <li>
                    <strong>Review by client</strong>
                    <p>
                      Blocked contractors come first. Inspect the original text
                      and structured result.
                    </p>
                  </li>
                  <li>
                    <strong>Prepare the client update</strong>
                    <p>
                      Generate a factual draft, review it and copy it. Nothing
                      is sent automatically.
                    </p>
                  </li>
                </ol>
              </section>
              <div>
                <section className="panel about-panel">
                  <div className="panel-kicker">Configurable providers</div>
                  <h2>Your choice of model.</h2>
                  {config?.providers.map((p) => (
                    <div className="provider-item" key={p.id}>
                      <span>
                        <strong>{p.label}</strong>
                        <small>
                          {p.paid ? "Paid" : "Free tier"}
                          {p.model && ` · ${p.model}`}
                        </small>
                      </span>
                      <span
                        className="pill"
                        data-status={p.status === "ready" ? "done" : p.status === "rate_limited" ? "waiting" : "fresh"}
                      >
                        <span className="pill-dot" />
                        {PROVIDER_STATUS[p.status]}
                      </span>
                    </div>
                  ))}
                  <p className="muted">
                    Gemini's free tier is the default. The server operator
                    confirms that the Google project is eligible; this app
                    cannot check billing. OpenAI and Claude are paid and stay
                    off until paid use is enabled on the server. There is no
                    automatic cross-provider fallback.
                  </p>
                </section>
                <section className="panel about-panel">
                  <h2>Know what you are reviewing.</h2>
                  <p>
                    Sample mode uses the exact six supplied updates and fixed
                    expected results. It never calls an LLM. Live mode always
                    uses the chosen provider.
                  </p>
                  <p>
                    “Corvale” is grouped with “Corvale Billing.” Unknown hours
                    stay unknown. Repeat blockers use text matches on earlier
                    report dates; “day 3” is a separate source-reported signal.
                  </p>
                </section>
              </div>
            </div>
          ) : tab === "history" ? (
            <section className="panel history-panel">
              <div className="panel-heading">
                <h2>Saved batches</h2>
                <span className="muted">Most recent 50</span>
              </div>
              {!batches.length ? (
                <Empty
                  title="Your first digest starts here"
                  body="Import the original sample or your own contractor updates."
                >
                  <button className="primary" onClick={() => open(true)}>
                    Try the six-row sample
                  </button>
                </Empty>
              ) : (
                <div className="table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Report date</th>
                        <th>Extraction</th>
                        <th>Results</th>
                        <th>Tokens</th>
                        <th>Est. cost</th>
                        <th>
                          <span className="sr-only">Actions</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {batches.map((b) => (
                        <tr key={b.id}>
                          <td>
                            <button
                              className="date-link"
                              onClick={() => void selectBatch(b.id)}
                            >
                              {prettyDate(b.report_date)}
                            </button>
                            <small>
                              {new Date(b.created_at).toLocaleTimeString(
                                "en-ZA",
                                {
                                  hour: "2-digit",
                                  minute: "2-digit",
                                  timeZone: "Africa/Johannesburg",
                                },
                              )}{" "}
                              SAST
                            </small>
                          </td>
                          <td>
                            {b.mode === "demo" ? "Sample demo" : providerLabel(b.provider)}
                            <small>
                              {b.mode === "demo" ? "" : `${b.model} · `}
                              {BILLING[b.billing]}
                            </small>
                          </td>
                          <td>
                            {b.valid_count}/{b.row_count} validated
                            <small>
                              {b.failed_count
                                ? `${b.failed_count} to review`
                                : b.state}
                            </small>
                          </td>
                          <td>
                            {(
                              b.input_tokens + b.output_tokens
                            ).toLocaleString()}
                            {!b.usage_complete ? " + unknown" : ""}
                          </td>
                          <td>{money(b.cost_usd)}</td>
                          <td>
                            <button
                              className="icon-btn danger-icon"
                              aria-label={`Delete batch ${b.id}`}
                              onClick={() => setDeleteId(b.id)}
                            >
                              <Trash2 size={16} />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          ) : !batch ? (
            <section className="panel welcome">
              <div className="welcome-visual">
                <div className="mini-sheet">
                  <span />
                  <span />
                  <span />
                </div>
              </div>
                            <h2>End the day with clarity.</h2>
              <p>
                Turn contractor updates into a digest that puts
                <br className="desktop" /> blockers first and keeps every client
                in view.
              </p>
              <div className="welcome-actions">
                <button className="primary" onClick={() => open(true)}>
                  <Layers3 size={17} />
                  Try the six-row sample
                </button>
                <button className="secondary" onClick={() => open()}>
                  <Plus size={17} />
                  Import your updates
                </button>
              </div>
              <div className="welcome-footer">
                <ShieldCheck size={15} />
                Private records<span>·</span>Schema-validated results
                <span>·</span>Gemini, OpenAI & Claude
              </div>
            </section>
          ) : (
            <>
              {batch.mode === "demo" && (
                <div className="demo-banner">
                  <span className="demo-icon">
                    <Layers3 size={18} />
                  </span>
                  <div>
                    <strong>You’re viewing the original sample</strong>
                    <span>
                      Six supplied updates · fixed expected results · no LLM
                      calls or charges
                    </span>
                  </div>
                  <button className="text-button" onClick={() => open()}>
                    Create a live digest
                    <Plus size={14} />
                  </button>
                </div>
              )}
              <div className="digest-date-row">
                <div>
                  <span className="date-icon">
                    <Clock3 size={16} />
                  </span>
                  <strong>{prettyDate(batch.report_date)}</strong>
                  <span className="tag grey">
                    {batch.valid_count} of {batch.row_count} validated
                  </span>
                </div>
                <div className="batch-switch">
                  <select
                    aria-label="Select saved batch"
                    value={batch.id}
                    onChange={(e) => void selectBatch(e.target.value)}
                  >
                    {batches.map((b) => (
                      <option value={b.id} key={b.id}>
                        {prettyDate(b.report_date)} ·{" "}
                        {b.mode === "demo" ? "Sample" : providerLabel(b.provider)} ·{" "}
                        {b.id.slice(0, 4)}
                      </option>
                    ))}
                  </select>
                  <button
                    className="icon-btn"
                    disabled={refreshing}
                    onClick={() => void selectBatch(batch.id, false)}
                    aria-label="Refresh current batch"
                  >
                    <RefreshCw size={16} className={refreshing ? "spin" : ""} />
                  </button>
                </div>
              </div>
              {(batch.state === "processing" ||
                batch.state === "interrupted") && (
                <div className="notice amber">
                  <LoaderCircle size={18} />
                  <span>
                    {batch.state === "processing"
                      ? "This batch is still processing. Refresh to see saved progress."
                      : "Processing was interrupted. Saved rows are preserved; pending rows need a new import."}
                  </span>
                </div>
              )}
              <div className="stats-grid">
                <div className="stat">
                  <div>
                    <span>Contractor updates</span>
                    <Users size={18} />
                  </div>
                  <strong>
                    {batch.row_count}
                    <small>across {clients} client{clients === 1 ? "" : "s"}</small>
                  </strong>
                </div>
                <div className="stat attention-stat">
                  <div>
                    <span>Need attention</span>
                    <AlertCircle size={18} />
                  </div>
                  <strong>
                    {blocked.length}
                    <small>
                      {blocked.length === 1
                        ? "contractor is"
                        : "contractors are"}{" "}
                      blocked
                    </small>
                  </strong>
                </div>
                <div className="stat">
                  <div>
                    <span>Known hours</span>
                    <Clock3 size={18} />
                  </div>
                  <strong>
                    {hours}
                    <small>
                      {unknown
                        ? `${unknown} not stated`
                        : "all hours accounted for"}
                    </small>
                  </strong>
                </div>
                <div className="stat">
                  <div>
                    <span>On track</span>
                    <CheckCheck size={18} />
                  </div>
                  <strong>
                    {ontrack.length}
                    <small>
                      {absent.length} absent
                      {batch.failed_count
                        ? ` · ${batch.failed_count} to review`
                        : ""}
                    </small>
                  </strong>
                </div>
              </div>
              <div className="content-grid">
                <div className="digest-list">
                  <div className="list-heading">
                    <h2>
                      Client overview <span>{clients}</span>
                    </h2>
                    <span>Blocked updates first</span>
                  </div>
                  <div className="filter-toolbar">
                    <div
                      className="tabs"
                      role="group"
                      aria-label="Filter status"
                    >
                      {[
                        { id: "all", label: "All updates", n: valid.length },
                        { id: "blocked", label: "Blocked", n: blocked.length },
                        { id: "absent", label: "Absent", n: absent.length },
                      ].map((t) => (
                        <button
                          className={filter === t.id ? "selected" : ""}
                          key={t.id}
                          onClick={() => setFilter(t.id)}
                          aria-pressed={filter === t.id}
                        >
                          {t.label}
                          <span>{t.n}</span>
                        </button>
                      ))}
                    </div>
                    <div className="search">
                      <Search size={16} />
                      <input
                        aria-label="Search updates"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Search updates…"
                      />
                    </div>
                  </div>
                  {batch.failed_count > 0 && (
                    <section className="review-panel">
                      <div>
                        <TriangleAlert size={19} />
                        <h2>
                          {batch.failed_count} update
                          {batch.failed_count === 1 ? " needs" : "s need"} review
                        </h2>
                      </div>
                      {rows
                        .filter((r) => r.state === "failed")
                        .map((r) => (
                          <details key={r.id}>
                            <summary>
                              Row {r.position + 1} · {r.error}
                            </summary>
                            <p>{r.raw}</p>
                            <small>
                              {r.attempts.length} extraction attempt
                              {r.attempts.length === 1 ? "" : "s"}. Other rows
                              were saved.
                            </small>
                          </details>
                        ))}
                    </section>
                  )}
                  {rows.some((r) => r.state === "pending") && (
                    <div className="notice amber">
                      <AlertCircle size={17} />
                      {rows.filter((r) => r.state === "pending").length} updates
                      have not completed extraction.
                    </div>
                  )}
                  {groups.length ? (
                    groups.map((g) => (
                      <ClientCard
                        key={`${batch.id}-${g.name}`}
                        client={g.name}
                        color={groupColor.get(g.name)!}
                        rows={g.records}
                        batchId={batch.id}
                        notice={notice}
                      />
                    ))
                  ) : (
                    <div className="panel">
                      <Empty
                        title="No updates in this view"
                        body={
                          valid.length
                            ? "Try another status or search term."
                            : "Failed updates are listed in the review queue."
                        }
                      />
                    </div>
                  )}
                </div>
                <aside className="digest-aside">
                  <section className="panel day-snapshot">
                    <div className="panel-kicker">At a glance</div>
                    <h2>The day in focus</h2>
                    <Battery rows={valid} summary />
                    {STATUS_ORDER.map((status) => (
                      <div className="legend-row" key={status}>
                        <span>
                          <i className="dot" data-status={ROLE[status]} />
                          {sentence(status)}
                        </span>
                        <strong>{valid.filter((r) => r.data?.status === status).length}</strong>
                      </div>
                    ))}
                    <div className="snapshot-note">
                      {blocked.length
                        ? `${blocked.length} ${blocked.length === 1 ? "dependency needs" : "dependencies need"} a next step.`
                        : "No blockers in the validated updates."}
                    </div>
                  </section>
                  <section className="panel blocker-history">
                    <div className="panel-kicker">
                      <History size={14} />
                      Blocker history
                    </div>
                    <h2>Keep an eye on these</h2>
                    {valid
                      .filter((r) => r.repeated.length || r.reported_days)
                      .map((r) => (
                        <div className="repeat-item" key={r.id}>
                          <span className="repeat-icon">
                            <RefreshCw size={16} />
                          </span>
                          <div>
                            <strong>{r.data?.contractor}</strong>
                            <p>{r.data?.blockers.join("; ")}</p>
                            <span className={`muted${r.repeated.length ? " is-late" : ""}`}>
                              {r.repeated.length
                                ? "Seen on earlier report date"
                                : `Day ${r.reported_days} · source reported`}
                            </span>
                          </div>
                        </div>
                      ))}
                    {!valid.some(
                      (r) => r.repeated.length || r.reported_days,
                    ) && (
                      <p className="muted">
                        No matching blockers on earlier report dates.
                      </p>
                    )}
                    <small>
                      Matches use the same contractor, client and normalised
                      blocker text. Sample history stays separate from live
                      data.
                    </small>
                  </section>
                  <section className="panel usage-panel">
                    <div className="panel-kicker">
                      <SlidersHorizontal size={14} />
                      Batch usage
                    </div>
                    <h2>Small details, accounted for.</h2>
                    <dl>
                      <div>
                        <dt>Mode</dt>
                        <dd>
                          {batch.mode === "demo"
                            ? "Sample demo"
                            : providerLabel(batch.provider)}
                        </dd>
                      </div>
                      {batch.mode === "live" && (
                        <div>
                          <dt>Model</dt>
                          <dd>{batch.model}</dd>
                        </div>
                      )}
                      <div>
                        <dt>Billing</dt>
                        <dd>{BILLING[batch.billing]}</dd>
                      </div>
                      <div>
                        <dt>Input tokens</dt>
                        <dd>
                          {batch.input_tokens.toLocaleString()}
                          {!batch.usage_complete ? " + unknown" : ""}
                        </dd>
                      </div>
                      <div>
                        <dt>Output tokens</dt>
                        <dd>
                          {batch.output_tokens.toLocaleString()}
                          {!batch.usage_complete ? " + unknown" : ""}
                        </dd>
                      </div>
                      <div className="cost-row">
                        <dt>Estimated cost</dt>
                        <dd>{money(batch.cost_usd)}</dd>
                      </div>
                    </dl>
                    <small>
                      {batch.mode === "demo"
                        ? "No LLM call was made for this sample."
                        : batch.cost_usd === null
                          ? batch.usage_complete
                            ? "Configure model-specific token rates to estimate cost."
                            : "An attempt reported no token counts, so the totals and cost stay unknown."
                          : batch.billing === "free-tier"
                            ? "Zero rate, because the operator confirmed the free tier. This is not a billing check."
                            : "Based on configured model rates, including retries. Not a provider invoice."}
                    </small>
                  </section>
                  <div className="digest-footnote">
                    <ShieldCheck size={16} />
                    <span>
                      Original source retained.
                      <br />
                      Review facts before sharing.
                    </span>
                  </div>
                </aside>
              </div>
            </>
          )}
          <footer className="page-footer">
            <span>ReWorks EOD Digest</span>
            <span>Built for a clearer next step.</span>
          </footer>
        </main>
      </div>
      {modal && (
        <NewBatch
          config={config}
          onClose={() => setModal(false)}
          onCreated={(b) => void created(b)}
          notice={notice}
          initialSample={initialSample}
        />
      )}
      {toast && (
        <div className="toast" role="status">
          <CheckCheck size={17} />
          {toast}
        </div>
      )}
      {deleteId && (
        <div className="modal-backdrop">
          <div
            className="confirm-modal"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="delete-title"
          >
            <Trash2 size={26} />
            <h2 id="delete-title">Delete this batch?</h2>
            <p>
              Its source updates, extracted records and usage log will be
              removed. This cannot be undone.
            </p>
            <div>
              <button
                className="secondary"
                autoFocus
                disabled={deleting}
                onClick={() => setDeleteId(null)}
              >
                Keep batch
              </button>
              <button
                className="danger"
                disabled={deleting}
                onClick={() => void remove()}
              >
                {deleting ? "Deleting…" : "Delete batch"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
