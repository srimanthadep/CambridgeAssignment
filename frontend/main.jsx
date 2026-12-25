import React, { useState as state, useEffect as effect, useRef } from "react";
import { createRoot } from "react-dom/client";
import { createPortal } from "react-dom";
import WaveOnly, { playWithWave } from "./WaveOnly";
import * as Select from "@radix-ui/react-select";
import { DayPicker } from "react-day-picker";
import "react-day-picker/style.css";
import { createClient } from "@supabase/supabase-js";
import {
  LayoutDashboard,
  Users,
  PhoneCall,
  CalendarClock,
  ChartNoAxesCombined,
  Settings,
  AudioLines,
  Play,
  Pause,
  Pencil,
  Plus,
  Bell,
  Moon,
  Sun,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  LogOut,
  LogIn,
  ChevronRight,
  ChevronDown,
  ArrowRight,
  Search,
  X,
  FileText,
  CircleAlert,
  Target,
  CalendarDays,
  Check,
  Upload,
  Download,
  Headphones,
  Clock3,
  ListChecks,
  Eye,
  EyeOff,
  Mic,
  MessageSquareQuote,
  TriangleAlert,
  ArrowUpRight,
  SlidersHorizontal,
} from "lucide-react";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
} from "recharts";
import "@fontsource/inter/400.css";
import "@fontsource/inter/500.css";
import "@fontsource/inter/600.css";
import "@fontsource/inter/700.css";
import "./style.css";
let cfg, client, token;
const pages = ["Dashboard", "Investors", "Follow-ups", "Analytics", "Settings"],
  icons = [
    LayoutDashboard,
    Users,
    CalendarClock,
    ChartNoAxesCombined,
    Settings,
  ];
const types = {
  goal: ["Goal", Target, "blue"],
  life_event: ["Life event", CalendarDays, "green"],
  objection: ["Objection", TriangleAlert, "orange"],
  follow_up: ["Follow-up", CalendarClock, "purple"],
};
const today = new Date().toLocaleDateString("sv-SE"),
  inr = (n) => (n == null ? "" : "₹" + n.toLocaleString("en-IN"));
const fmt = (s, year = true) =>
  !s
    ? "No date"
    : s.length === 4
      ? s
      : new Date(
        s.length === 7 ? s + "-01T12:00" : s + "T12:00",
      ).toLocaleDateString("en-GB", {
        month: "short",
        ...(s.length === 10 ? { day: "numeric" } : {}),
        ...(year ? { year: "numeric" } : {}),
      });
const active = (t) => t.status !== "Done",
  late = (t) =>
    active(t) &&
    t.timeframe &&
    t.timeframe < today.slice(0, t.timeframe.length);
const saveJson = (o) => {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify(o, null, 2)], { type: "application/json" }),
  );
  a.download = (o.call_id || o.id) + ".json";
  a.click();
  URL.revokeObjectURL(a.href);
};
async function api(path, body, signal) {
  const apiOrigin = import.meta.env.VITE_API_ORIGIN || "";
  let r = await fetch(apiOrigin + "/api/" + path, {
    signal,
    headers: {
      "X-Recall": "1",
      ...(token ? { Authorization: "Bearer " + token } : {}),
      ...(body instanceof FormData
        ? {}
        : { "Content-Type": "application/json" }),
    },
    ...(body
      ? {
        method: "POST",
        body: body instanceof FormData ? body : JSON.stringify(body),
      }
      : {}),
  });
  if (path.startsWith("clip/") && r.ok)
    return URL.createObjectURL(await r.blob());
  let data = await r.json();
  if (!r.ok) {
    const error = new Error(data.error || "The request failed. Try again.");
    error.status = r.status;
    throw error;
  }
  return data;
}
function Brand() {
  return (
    <div className="brand" aria-label="Cambridge Wealth">
      <img className="brand-logo" src="/cambridge-wealth.png" alt="" />
      <strong>Cambridge Wealth</strong>
    </div>
  );
}
function Dropdown({
  value,
  defaultValue,
  onValueChange,
  name,
  children,
  ...triggerProps
}) {
  const [selected, setSelected] = state(defaultValue);
  const [trigger, setTrigger] = state(null);
  const current = String(value ?? selected ?? "");
  // Radix reserves the empty string for its placeholder.
  const optionValue = (value) => "option:" + value;
  return (
    <Select.Root
      value={optionValue(current)}
      onValueChange={(next) => {
        const value = next.slice("option:".length);
        setSelected(value);
        onValueChange?.(value);
      }}
    >
      {name && <input type="hidden" name={name} value={current} />}
      <Select.Trigger
        {...triggerProps}
        ref={setTrigger}
        className="select-trigger"
      >
        <Select.Value />
        <Select.Icon asChild>
          <ChevronDown />
        </Select.Icon>
      </Select.Trigger>
      <Select.Portal container={trigger?.closest("dialog") || undefined}>
        <Select.Content
          className="select-menu"
          position="popper"
          sideOffset={6}
        >
          <Select.Viewport className="select-options">
            {React.Children.map(children, (option) => {
              if (!option) return null;
              const { value, disabled, children } = option.props;
              return (
                <Select.Item
                  className="select-option"
                  value={optionValue(value ?? children)}
                  disabled={disabled}
                >
                  <Select.ItemText>{children}</Select.ItemText>
                  <Select.ItemIndicator className="select-check">
                    <Check />
                  </Select.ItemIndicator>
                </Select.Item>
              );
            })}
          </Select.Viewport>
        </Select.Content>
      </Select.Portal>
    </Select.Root>
  );
}

function Auth() {
  const [visible, setVisible] = state(false);
  const [error, setError] = state("");
  const [busy, setBusy] = state(false);

  async function signIn(event) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    setError("");
    setBusy(true);
    try {
      const session = await api("login", {
        username: values.get("username"),
        password: values.get("password"),
      });
      const result = await client.auth.setSession(session);
      if (result.error) throw result.error;
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }

  const [contact, setContact] = state(false);
  const support = "mailto:support@cambridgewealth.in";

  return (
    <main className="signin">
      <section className="signin-art" aria-hidden="true">
        <p>Cambridge Wealth · Counsellor workspace</p>
        <div className="signin-headline">Every call<br />in context</div>
        <img src="/counsellor-phone.png" alt="" />
      </section>
      <section className="signin-panel">
        <div className="between signin-top">
          <Brand />
        </div>
        <form className="stack" onSubmit={signIn}>
          <h1>Sign in</h1>
          <input
            aria-label="Username"
            placeholder="Username"
            name="username"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            required
          />
          <div className="password-field">
            <input
              aria-label="Password"
              placeholder="Password"
              name="password"
              autoComplete="current-password"
              required
              type={visible ? "text" : "password"}
            />
            <button
              type="button"
              aria-label={visible ? "Hide password" : "Show password"}
              onClick={() => setVisible(!visible)}
            >
              {visible ? <EyeOff /> : <Eye />}
            </button>
          </div>
          {error && <div role="alert">{error}</div>}
          <button disabled={busy} className="primary">
            <LogIn /> {busy ? "Signing in…" : "Sign in"}
          </button>
        </form>
        <div className="between wrap signin-bottom">
          <small>© {new Date().getFullYear()} Cambridge Wealth</small>
          <div className="row">
            <button type="button" onClick={() => setContact(true)}>Contact us</button>
            <a href="https://www.cambridgewealth.in/" target="_blank" rel="noreferrer">
              Website <ArrowUpRight />
            </a>
          </div>
        </div>
      </section>
      {contact && (
        <Modal title="Contact Cambridge Wealth" close={() => setContact(false)}>
          <a href={support}>support@cambridgewealth.in</a>
          <p>1, Suvarnarekha Boulevard, Prabhat Road, Erandwane, Pune, Maharashtra 411004</p>
          <a href="https://www.cambridgewealth.in/your-questions-our-answers-always-just-a-call-away" target="_blank" rel="noreferrer">
            Contact page <ArrowUpRight />
          </a>
        </Modal>
      )}
    </main>
  );
}
function Tabs({ items, value, set }) {
  return (
    <div className="tabs">
      {items.map((x, i) => (
        <button
          key={x}
          className={i === value ? "selected" : ""}
          onClick={() => set(i)}
          type="button"
        >
          {x}
        </button>
      ))}
    </div>
  );
}
function Modal({ title, close, children, className }) {
  const node = useRef();
  effect(() => {
    let d = node.current;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      className={className}
      ref={node}
      onCancel={(e) => {
        e.stopPropagation();
        e.preventDefault();
        close();
      }}
    >
      <div className="between top">
        <h2>{title}</h2>
        <button aria-label="Close" onClick={close}>
          <X />
        </button>
      </div>
      <div className="stack inner">{children}</div>
    </dialog>
  );
}
function Avatar({ name }) {
  return (
    <i
      className={
        ["blue", "purple", "green", "orange", "pink"][name.charCodeAt(0) % 5]
      }
    >
      {name
        .split(" ")
        .slice(0, 2)
        .map((x) => x[0])
        .join("")}
    </i>
  );
}
function Person({ p, sub }) {
  return (
    <div className="row">
      <Avatar name={p.name} />
      <div>
        <b>{p.name}</b>
        <small>{sub || p.id}</small>
      </div>
    </div>
  );
}
function Clip({ id, turn }) {
  return <ClipPlayer key={id + "/" + turn} path={"clip/" + id + "/" + turn} />;
}
const timeLabel = (s) =>
  Math.floor(s / 60) + ":" + String(Math.floor(s % 60)).padStart(2, "0");
function ClipPlayer({ path }) {
  const ref = useRef(null);
  const [status, setStatus] = state("idle");
  const [playing, setPlaying] = state(false);
  const [elapsed, setElapsed] = state(0);
  const [duration, setDuration] = state(0);
  effect(() => {
    const audio = ref.current;
    return () => {
      audio.pause();
      if (audio.src) URL.revokeObjectURL(audio.src);
    };
  }, []);
  async function toggle() {
    const audio = ref.current;
    if (!audio.paused) return audio.pause();
    if (status !== "ready") {
      setStatus("loading");
      try {
        const src = await api(path);
        if (!audio.isConnected) return URL.revokeObjectURL(src);
        if (audio.src) URL.revokeObjectURL(audio.src);
        audio.src = src;
        setStatus("ready");
      } catch {
        setStatus("error");
        return;
      }
    }
    try {
      await playWithWave(audio);
    } catch (error) {
      if (!["NotAllowedError", "AbortError"].includes(error.name))
        setStatus("error");
    }
  }
  const style =
    status === "ready" && getComputedStyle(document.documentElement);
  return (
    <>
      <audio
        hidden
        ref={ref}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onError={() => setStatus("error")}
        onDurationChange={(e) =>
          setDuration(
            Number.isFinite(e.target.duration) ? e.target.duration : 0,
          )
        }
        onTimeUpdate={(e) => setElapsed(Math.floor(e.target.currentTime))}
      />
      {status === "ready" ? (
        <div className="clip-player">
          <button
            className="primary"
            type="button"
            aria-label={playing ? "Pause clip" : "Play clip"}
            onClick={toggle}
          >
            {playing ? <Pause /> : <Play />}
          </button>
          <WaveOnly
            audioRef={ref}
            color={style.getPropertyValue("--brand").trim()}
            track={style.getPropertyValue("--sub").trim()}
            thickness={5}
          />
          <small>
            {timeLabel(elapsed)} / {timeLabel(duration)}
          </small>
        </div>
      ) : (
        <button
          type="button"
          className="outline"
          disabled={status === "loading"}
          onClick={toggle}
        >
          <Headphones />
          {status === "error"
            ? "Clip unavailable · retry"
            : status === "loading"
              ? "Loading…"
              : "Play clip"}
        </button>
      )}
    </>
  );
}
function Evidence({ p, s }) {
  let r = p.rows.find((x) => x.call.call_id === s.call);
  return (
    <details className="evidence">
      <summary>
        <MessageSquareQuote />
        <span>
          {s.call} · Turn {s.turn}
        </span>
        {r?.audio && <Headphones />}
        <ChevronDown className="evidence-chevron" />
      </summary>
      <div className="evidence-body">
        <blockquote>“{s.quote}”</blockquote>
        {r?.audio && <Clip id={r.audio} turn={s.turn} />}
      </div>
    </details>
  );
}
function Signal({ p, s, toggle, edit }) {
  let [label, I, color] =
    types[s.type] ||
    ("before" in s
      ? ["Change", ArrowRight, "blue"]
      : ["Review", CircleAlert, "orange"]);
  return (
    <article className="card stack signal">
      <div className="row wrap signal-header">
        <span className={color + " pill"}>
          <I />
          {label}
        </span>
        <span className="muted cap">
          {[s.subject, s.status, s.status && late(s) && "Past date"]
            .filter(Boolean)
            .join(" · ")}
        </span>
        {(s.amount_inr != null || s.timeframe) && (
          <b>
            {inr(s.amount_inr)}{" "}
            {s.timeframe &&
              (s.amount_inr != null ? " · " : "") + fmt(s.timeframe)}
          </b>
        )}
      </div>
      {s.message && <b>{s.message}</b>}
      {s.before && (
        <div className="muted">
          Previously {inr(s.before.amount_inr)}{" "}
          {s.before.summary || s.before.quote}
          <Evidence p={p} s={s.before} />
        </div>
      )}
      {s.summary || (!s.message ? "" : s.quote)}
      <Evidence p={p} s={s} />
      {s.context?.length > 0 && (
        <div className="muted">
          Related evidence
          {s.context.map((x, i) => (
            <Evidence key={i} p={p} s={x} />
          ))}
        </div>
      )}
      {s.update && (
        <div>
          Later evidence <Evidence p={p} s={s.update} />
        </div>
      )}
      <div className="signal-actions">
        {edit && Number.isInteger(s.index) && (
          <button className="outline" onClick={() => edit(s)}>
            <Pencil /> Edit signal
          </button>
        )}
        {s.status && (
          <button className="outline" onClick={() => toggle(s)}>
            <Check />
            {s.status !== "Done" ? "Mark done" : "Reopen"}
          </button>
        )}
      </div>
    </article>
  );
}
function ChangeCard({ p, s }) {
  const callDate = (cid) =>
    p.rows.find((x) => x.call.call_id === cid)?.call.date;
  const beforeDate = s.before && callDate(s.before.call);
  const afterDate = callDate(s.call);
  const label = s.label || (s.before ? "Updated" : "New");
  const [tone, Icon] = /objection|concern|risk/i.test(label)
    ? ["orange", TriangleAlert]
    : /amount|budget|goal|destination|timeline/i.test(label)
      ? ["blue", Target]
      : /life|family|retir/i.test(label)
        ? ["purple", CalendarDays]
        : ["green", CalendarClock];
  const beforeText = s.before_value || s.before?.quote;
  const afterText = s.after_value || s.quote;
  const hasStructuredValues = !!(s.before_value || s.after_value);
  return (
    <article className="card stack change-card">
      <div className="between wrap change-head">
        <span className={tone + " pill"}>
          <Icon />
          {label}
        </span>
        <span className="change-dates">
          {beforeDate ? `${fmt(beforeDate)} → ${fmt(afterDate)}` : fmt(afterDate)}
        </span>
      </div>
      {hasStructuredValues && <p className="change-summary">{s.summary}</p>}
      <div className={s.before ? "change-diff" : "change-diff is-new"}>
        {s.before && (
          <div className="change-side change-before">
            <span className="change-eyebrow">
              Before{beforeDate ? " · " + fmt(beforeDate) : ""}
            </span>
            <strong className={s.before_value ? "change-value" : "change-excerpt"}>
              {beforeText}
            </strong>
            <Evidence p={p} s={s.before} />
          </div>
        )}
        {s.before && (
          <span className="change-arrow" aria-hidden="true">
            <ArrowRight />
          </span>
        )}
        <div className="change-side change-after">
          <span className="change-eyebrow">
            {s.before ? "After" : "New"}
            {afterDate ? " · " + fmt(afterDate) : ""}
          </span>
          <strong className={s.after_value ? "change-value" : "change-excerpt"}>
            {afterText}
          </strong>
          <Evidence p={p} s={s} />
        </div>
      </div>
      {!hasStructuredValues && <p className="change-summary">{s.summary}</p>}
    </article>
  );
}
function Brief({ p, close, refresh, initial }) {
  let [tab, T] = state(initial ? 1 : 0),
    [call, C] = state(initial || p.rows.at(-1).call.call_id),
    [msg, M] = state(""),
    [generating, G] = state(false),
    [editing, Edit] = state(null);
  const autoAttempted = useRef(new Set());
  const pollTimer = useRef(null);
  const r = p.rows.find((x) => x.call.call_id === call);
  const briefRevision = p.rows
    .map((x) => `${x.call.call_id}:${x.call.date}:${x.version}:${x.reviews?.length || 0}:${x.result?.signals?.length || 0}`)
    .join("|");
  async function runBrief(version, auto = false) {
    if (!auto) M("");
    G(true);
    try {
      const res = await api("brief", { id: p.id, version, auto });
      if (res.pending) {
        clearTimeout(pollTimer.current);
        pollTimer.current = setTimeout(async () => {
          await refresh();
          G(false);
        }, 2500);
        return;
      }
      await refresh();
      G(false);
    } catch (error) {
      M(error.message);
      G(false);
    }
  }
  effect(() => () => clearTimeout(pollTimer.current), []);
  effect(() => {
    if (tab !== 2 || p.brief_ready || p.rows.length < 2 || !hasModel() || generating)
      return;
    const key = p.id + "|" + briefRevision;
    if (autoAttempted.current.has(key)) return;
    autoAttempted.current.add(key);
    runBrief(autoBriefModel(p), true);
  }, [tab, p.brief_ready, p.rows.length, briefRevision, p.id]);
  const render = (s, i) => (
    <Signal
      key={s.call + "-" + s.turn + i}
      p={p}
      s={s}
      edit={Edit}
      toggle={async (s) => {
        try {
          await api("done", { call: s.call, id: s.id, done: s.status !== "Done" });
          await refresh();
        } catch (e) {
          M(e.message);
        }
      }}
    />
  );
  const briefForm = (
    <form
      className="row wrap"
      onSubmit={(event) => {
        event.preventDefault();
        runBrief(new FormData(event.currentTarget).get("version"));
      }}
    >
      <ModelSelect />
      <button className="primary" disabled={generating || !hasModel()}>
        {generating
          ? "Generating brief…"
          : p.brief_ready
            ? "Regenerate brief"
            : "Generate brief"}
      </button>
    </form>
  );
  return (
    <Modal close={close} title={p.name}>
      <div className="between wrap">
        <span>
          {p.id} · {p.rows.length} {p.rows.length === 1 ? "call" : "calls"}
        </span>
        <div className="record-actions">
          <button
            className="outline"
            onClick={() => Edit({ kind: "investor" })}
          >
            <Pencil /> Edit investor
          </button>
          <button className="outline" onClick={() => saveJson(p)}>
            <Download />
            Export brief
          </button>
        </div>
      </div>
      <Tabs
        items={[
          "Brief",
          "Calls",
          p.changes.length ? `Changes (${p.changes.length})` : "Changes",
          "Promises",
        ]}
        value={tab}
        set={T}
      />
      {msg && <div role="alert">{msg}</div>}
      {editing && (
        <ManageEditor
          item={editing}
          person={p}
          close={() => Edit(null)}
          finished={async (removed) => {
            Edit(null);
            await refresh();
            if (removed) close();
          }}
        />
      )}
      {tab === 0 && (
        <>
          {briefForm}
          {generating && <Skeleton />}
          {!generating && !p.brief_ready && (
            <small>Generate a brief for the latest call history.</small>
          )}
          {p.overview.map((item, index) => (
            <article className="card stack signal" key={index}>
              {item.summary}
              <Evidence p={p} s={item} />
            </article>
          ))}
          {p.warnings.map(render)}
          {p.current.length > 0 && (
            <h3>Latest goals, life events and concerns</h3>
          )}
          {p.current.map(render)}
          <h3>Outstanding promises</h3>
          {p.tasks.filter(active).map(render)}
          {!p.tasks.some(active) && "No open promises."}
        </>
      )}
      {tab === 1 && (
        <>
          <Dropdown aria-label="Recent calls" value={call} onValueChange={C}>
            {p.rows
              .slice()
              .reverse()
              .map((x) => (
                <option key={x.call.call_id} value={x.call.call_id}>
                  {fmt(x.call.date)} · {x.call.call_id}
                </option>
              ))}
          </Dropdown>
          <div className="between wrap">
            <small>{r.model}</small>
            <div className="record-actions">
              <button
                className="outline"
                onClick={() => Edit({ kind: "call", call })}
              >
                <Pencil /> Edit call
              </button>
              {(r.model === "Reprocessing needed" || (!r.audio && !r.reviews.length)) && (
                <form
                  className="row wrap"
                  onSubmit={async (event) => {
                    event.preventDefault();
                    const version = new FormData(event.currentTarget).get(
                      "version",
                    );
                    M("");
                    G(true);
                    try {
                      await api("reprocess", { call, version });
                      await refresh();
                    } catch (error) {
                      M(error.message);
                    } finally {
                      G(false);
                    }
                  }}
                >
                  <ModelSelect />
                  <button
                    className="primary"
                    disabled={generating || !hasModel()}
                  >
                    {generating ? "Processing…" : r.model === "Reprocessing needed" ? "Generate call summary" : "Regenerate call summary"}
                  </button>
                </form>
              )}
              {r.model !== "Reprocessing needed" && (
                <button className="outline" onClick={() => saveJson(r.result)}>
                  <Download />
                  Call JSON
                </button>
              )}
            </div>
          </div>
          {generating && <Skeleton />}
          {r.result.signals.map((s, i) =>
            render({ ...s, ...s.evidence, call }, i),
          )}
          {r.model !== "Reprocessing needed" &&
            !r.result.signals.length &&
            "No signals detected. Review the transcript."}
          {r.reviews.map((a, i) => (
            <div key={i}>
              Turn {a.turn} · {a.label} → {inr(a.confirmed) || "Unconfirmed"}
            </div>
          ))}
          <h3>Transcript</h3>
          {r.call.turns.map((t) => (
            <div key={t.turn}>
              <small>
                Turn {t.turn} · {t.speaker}
                {t.speaker_inferred && " (inferred)"}
              </small>
              {t.text}
              {r.audio && (
                <Clip key={r.audio + t.turn} id={r.audio} turn={t.turn} />
              )}
            </div>
          ))}
        </>
      )}
      {tab === 2 &&
        (p.rows.length < 2 ? (
          <div className="card changes-empty">
            <b>Only one call recorded</b>
            <small>
              Upload a second conversation for {p.name} to automatically compare
              changes across calls.
            </small>
          </div>
        ) : p.brief_ready ? (
          p.changes.length ? (
            <>
              <div className="card between wrap changes-summary">
                <strong>
                  {p.changes.length}{" "}
                  {p.changes.length === 1 ? "change" : "changes"} across{" "}
                  {p.rows.length} calls
                </strong>
                <small>
                  {fmt(p.rows[0].call.date)} → {fmt(p.rows.at(-1).call.date)}
                </small>
              </div>
              {p.changes.map((item, i) => (
                <ChangeCard key={item.call + "-" + item.turn + "-" + i} p={p} s={item} />
              ))}
            </>
          ) : (
            <div className="card changes-empty">
              <b>No changes detected between calls</b>
              <small>
                All {p.rows.length} calls align with the previous plan and goals.
              </small>
            </div>
          )
        ) : generating || (!msg && hasModel()) ? (
          <>
            <small role="status">Comparing calls for changes…</small>
            <Skeleton />
          </>
        ) : !hasModel() ? (
          <div className="card changes-empty">
            <b>No extraction model configured</b>
            <small>Add an API key in .env to automatically compare calls.</small>
          </div>
        ) : null)}
      {tab === 3 &&
        (p.tasks.length ? p.tasks.map(render) : "No promises detected.")}
    </Modal>
  );
}
function DatePicker({ name, defaultValue, required }) {
  const [value, setValue] = state(defaultValue || "");
  const [open, setOpen] = state(false);
  const [month, setMonth] = state(
    value ? new Date(value + "T12:00:00") : new Date(),
  );
  return (
    <div className="date-picker">
      <input type="hidden" name={name} value={value} />
      <button
        type="button"
        className="outline date-trigger"
        aria-label="Choose date"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <CalendarDays />
        {value ? fmt(value) : "Choose date"}
      </button>
      {required && !value && (
        <input
          className="date-required"
          tabIndex={-1}
          required
          aria-label="Date required"
          value=""
          onChange={() => { }}
        />
      )}
      {open && createPortal(
        <Modal className="calendar-popover" title="Choose date" close={() => setOpen(false)}>
          <div className="calendar-selectors">
            <Dropdown
              aria-label="Month"
              value={month.getMonth()}
              onValueChange={(m) => setMonth(new Date(month.getFullYear(), Number(m), 1))}
            >
              {Array.from({ length: 12 }, (_, m) => (
                <option key={m} value={m}>
                  {new Date(2000, m, 1).toLocaleString("en", { month: "long" })}
                </option>
              ))}
            </Dropdown>
            <Dropdown
              aria-label="Year"
              value={month.getFullYear()}
              onValueChange={(y) => setMonth(new Date(Number(y), month.getMonth(), 1))}
            >
              {Array.from({ length: 201 }, (_, i) => (
                <option key={i} value={1900 + i}>{1900 + i}</option>
              ))}
            </Dropdown>
          </div>
          <DayPicker
            mode="single"
            month={month}
            onMonthChange={setMonth}
            selected={value ? new Date(value + "T12:00:00") : undefined}
            onSelect={(day) => {
              if (day) {
                setValue(day.toLocaleDateString("sv-SE"));
                setOpen(false);
              }
            }}
            fixedWeeks
            startMonth={new Date(1900, 0)}
            endMonth={new Date(2100, 11)}
          />
        </Modal>,
        document.body,
      )}
    </div>
  );
}

function ManageEditor({ item, person, close, finished }) {
  const [error, setError] = state("");
  const [busy, setBusy] = state(false);
  const isInvestor = item.kind === "investor";
  const isCall = item.kind === "call";
  const row = person.rows.find(
    (r) => r.call.call_id === (item.call || item.call_id),
  );
  // Kept from opening, so a background refresh cannot swap or remove the signal being edited.
  const [original] = state(() => row?.result.signals.find((s) => s.id === item.id));
  async function submit(event, remove = false) {
    event?.preventDefault();
    if (
      remove &&
      !window.confirm(
        isInvestor
          ? "Delete this investor and all their calls and audio?"
          : isCall
            ? "Delete this call and its audio?"
            : "Delete this signal?",
      )
    )
      return;
    const form = event?.currentTarget;
    const data = form ? new FormData(form) : null;
    const payload = isInvestor
      ? {
        action: remove ? "delete_investor" : "rename_investor",
        id: person.id,
        name: data?.get("name"),
      }
      : isCall
        ? {
          action: remove ? "delete_call" : "edit_call",
          call: item.call,
          date: data?.get("date"),
        }
        : {
          action: remove ? "delete_signal" : "edit_signal",
          call: item.call,
          signal_id: item.id,
          signal: remove
            ? undefined
            : {
              ...original,
              summary: data.get("summary"),
              subject: data.get("subject"),
              amount_inr:
                data.get("amount") === ""
                  ? null
                  : Number(data.get("amount")),
              timeframe: data.get("timeframe") || null,
              evidence: {
                turn: Number(data.get("turn")),
                quote: data.get("quote"),
              },
            },
        };
    setBusy(true);
    setError("");
    try {
      await api("manage", payload);
      await finished(remove && (isInvestor || isCall));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title={
        isInvestor ? "Edit investor" : isCall ? "Edit call" : "Edit signal"
      }
      close={close}
    >
      <form className="stack" onSubmit={submit}>
        {isInvestor ? (
          <label>
            Investor name
            <input
              name="name"
              defaultValue={person.name}
              required
              maxLength={150}
            />
          </label>
        ) : isCall ? (
          <label>
            Call date
            <DatePicker name="date" defaultValue={row.call.date} required />
          </label>
        ) : (
          <>
            <label>
              Summary
              <input name="summary" defaultValue={original.summary} required />
            </label>
            <label>
              Subject
              <input name="subject" defaultValue={original.subject} required />
            </label>
            <label>
              Amount in rupees
              <input
                name="amount"
                type="number"
                min="0"
                step="1"
                defaultValue={original.amount_inr ?? ""}
              />
            </label>
            <label>
              Timeframe
              <input
                name="timeframe"
                placeholder="YYYY, YYYY-MM or YYYY-MM-DD"
                defaultValue={original.timeframe ?? ""}
              />
            </label>
            <label>
              Evidence turn
              <input
                name="turn"
                type="number"
                min="1"
                defaultValue={original.evidence.turn}
                required
              />
            </label>
            <label>
              Exact quote
              <input
                name="quote"
                defaultValue={original.evidence.quote}
                required
              />
            </label>
          </>
        )}
        {error && <div role="alert">{error}</div>}
        <div className="between wrap">
          <button
            type="button"
            className="outline danger"
            disabled={busy}
            onClick={() => submit(null, true)}
          >
            Delete {isInvestor ? "investor" : isCall ? "call" : "signal"}
          </button>
          <button className="primary" disabled={busy}>
            {busy ? "Saving…" : "Save changes"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

const callFileTypes = [
  "txt",
  "json",
  "wav",
  "mp3",
  "m4a",
  "ogg",
  "webm",
  "flac",
  "mp4",
];
const callFileExtension = (file) => file?.name.split(".").pop().toLowerCase();
const callFileSize = (bytes) =>
  bytes >= 1_000_000
    ? (bytes / 1_000_000).toFixed(1) + " MB"
    : Math.max(1, Math.round(bytes / 1000)) + " KB";

function CallFilePicker({ file, onChange, disabled }) {
  const input = useRef(null);
  const depth = useRef(0);
  const [dragging, setDragging] = state(false);
  const [error, setError] = state("");

  function select(files) {
    if (!files?.length || disabled) return;
    const next = files[0];
    if (files.length !== 1) return setError("Choose one file per call.");
    if (
      !callFileTypes.includes(callFileExtension(next)) ||
      !next.name.includes(".")
    )
      return setError("Choose a supported recording, JSON or TXT file.");
    if (!next.size) return setError("This file is empty.");
    if (next.size > 25_000_000) return setError("Choose a file up to 25 MB.");
    setError("");
    onChange(next);
  }

  return (
    <section className="call-file-picker" aria-label="Recording or transcript">
      <input
        hidden
        ref={input}
        type="file"
        aria-label="Choose a recording or transcript"
        disabled={disabled}
        accept={callFileTypes.map((ext) => "." + ext).join(",")}
        onChange={(event) => {
          select(event.currentTarget.files);
          event.currentTarget.value = "";
        }}
      />
      <div
        className={
          "call-file-zone" +
          (dragging ? " is-dragging" : "") +
          (file ? " has-file" : "")
        }
        onDragEnter={(event) => {
          if (!event.dataTransfer.types.includes("Files")) return;
          event.preventDefault();
          if (!disabled) {
            depth.current++;
            setDragging(true);
          }
        }}
        onDragOver={(event) => {
          if (!event.dataTransfer.types.includes("Files")) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = disabled ? "none" : "copy";
        }}
        onDragLeave={() => {
          depth.current = Math.max(0, depth.current - 1);
          if (depth.current === 0) setDragging(false);
        }}
        onDrop={(event) => {
          event.preventDefault();
          depth.current = 0;
          setDragging(false);
          select(event.dataTransfer.files);
        }}
      >
        {file ? (
          <>
            <div className="call-file-selected" role="status">
              <span className="call-file-icon">
                {["json", "txt"].includes(callFileExtension(file)) ? (
                  <FileText aria-hidden="true" />
                ) : (
                  <AudioLines aria-hidden="true" />
                )}
              </span>
              <div className="call-file-details">
                <strong title={file.name}>{file.name}</strong>
                <small>
                  {callFileExtension(file).toUpperCase()} ·{" "}
                  {callFileSize(file.size)}
                </small>
              </div>
            </div>
            <div className="call-file-actions">
              <button
                type="button"
                className="outline"
                disabled={disabled}
                onClick={() => input.current.click()}
              >
                Replace
              </button>
              <button
                type="button"
                className="outline"
                aria-label="Remove file"
                disabled={disabled}
                onClick={() => {
                  setError("");
                  onChange(null);
                  requestAnimationFrame(() =>
                    input.current?.parentElement
                      .querySelector("[data-browse]")
                      ?.focus(),
                  );
                }}
              >
                <X aria-hidden="true" />
              </button>
            </div>
          </>
        ) : (
          <>
            <span className="call-file-icon">
              <Upload aria-hidden="true" />
            </span>
            <div className="call-file-caption">
              <strong>
                {dragging
                  ? "Drop your file here"
                  : "Drag and drop a recording or transcript"}
              </strong>
              <small>Audio, JSON or TXT · Up to 25 MB</small>
            </div>
            <button
              type="button"
              className="outline"
              data-browse
              disabled={disabled}
              onClick={() => input.current.click()}
            >
              Browse files
            </button>
          </>
        )}
      </div>
      {error && (
        <div role="alert" className="call-file-error">
          {error}
        </div>
      )}
    </section>
  );
}

function UploadCall({ people, close, finish, start, review }) {
  let [id, I] = state(""),
    [pending, P] = state(review || null),
    [vals, V] = state(() => review ? review.reviews.map(() => "") : []),
    [error, E] = state(""),
    [busy, B] = state(false),
    [file, setFile] = state(null);
  const json = callFileExtension(file) === "json";
  async function submit(e) {
    e.preventDefault();
    if (!pending && !file) return E("Choose a recording or transcript first.");
    E("");
    B(true);
    try {
      const form = new FormData(e.currentTarget);
      if (!pending) {
        form.set("file", file);
        const { job } = await api("uploads", form);
        start(job, file.name);
        return;
      }
      const result = await api("confirm", {
        key: pending.key,
        extra: pending.extra || [],
        values: vals.map((v) => (v === "?" ? null : Number(v))),
      });
      await finish(result.id);
    } catch (e) {
      E(e.message);
    } finally {
      B(false);
    }
  }
  return (
    <Modal
      title={pending ? "Verify recorded amounts" : "Add call"}
      close={() => !busy && close()}
    >
      <form className="stack" onSubmit={submit}>
        {pending ? (
          <>
            <p>
              Listen before saving. Select a value in whole rupees or mark it
              uncertain.
            </p>
            {pending.reviews.map((a, i) => {
              let set = (x) => V(vals.map((v, j) => (i === j ? x : v)));
              return (
                <section className="card stack" key={i}>
                  <b>
                    Turn {a.turn} · {a.label}
                  </b>
                  {a.text}
                  <div>
                    <Clip id={pending.key} turn={a.turn} />
                  </div>
                  <div className="row wrap">
                    {a.choices.map((n) => (
                      <button
                        type="button"
                        className={
                          vals[i] === String(n) ? "primary" : "outline"
                        }
                        key={n}
                        onClick={() => set(String(n))}
                      >
                        {inr(n)}
                      </button>
                    ))}
                    <button
                      type="button"
                      className={vals[i] === "?" ? "primary" : "outline"}
                      onClick={() => set("?")}
                    >
                      Unsure
                    </button>
                  </div>
                  <input
                    aria-label="Custom rupees"
                    placeholder="Custom amount in ₹"
                    required={vals[i] !== "?"}
                    value={vals[i] === "?" ? "" : vals[i]}
                    type="number"
                    step="1"
                    min="0"
                    onChange={(e) => set(e.target.value)}
                  />
                </section>
              );
            })}
            {!vals.length &&
              "No amounts detected. Check the transcript for missed numbers."}
            <details>
              <summary>Review full transcript</summary>
              {pending.turns.map((t) => (
                <div key={t.turn}>
                  {t.turn} · {t.text}
                  <Clip id={pending.key} turn={t.turn} />
                  <button
                    type="button"
                    onClick={() => {
                      P({
                        ...pending,
                        extra: [...(pending.extra || []), t.turn],
                        reviews: [
                          ...pending.reviews,
                          {
                            turn: t.turn,
                            label: "Added during review",
                            text: t.text,
                            choices: [],
                          },
                        ],
                      });
                      V([...vals, ""]);
                    }}
                  >
                    + Flag missed amount
                  </button>
                </div>
              ))}
            </details>
          </>
        ) : (
          <>
            <CallFilePicker
              file={file}
              disabled={busy}
              onChange={(next) => {
                setFile(next);
                E("");
              }}
            />
            {!json && (
              <>
                <label>
                  Investor
                  <Dropdown
                    name="id"
                    aria-label="Investor"
                    value={id}
                    onValueChange={I}
                  >
                    <option value="">New investor</option>
                    {people.map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.name} · {x.id}
                      </option>
                    ))}
                  </Dropdown>
                </label>
                <label>
                  Investor name
                  <input
                    key={id}
                    name="name"
                    required
                    readOnly={!!id}
                    defaultValue={people.find((x) => x.id === id)?.name}
                  />
                </label>
                <label>
                  Call date
                  <DatePicker name="date" defaultValue={today} required />
                </label>
              </>
            )}
            <label>
              Extraction version
              <ModelSelect />
            </label>
          </>
        )}
        {error && <div role="alert">{error}</div>}
        <button className="primary" disabled={busy || (!pending && !file)}>
          {busy
            ? pending ? "Saving…" : "Uploading…"
            : pending
              ? "Save reviewed call"
              : "Extract call signals"}
        </button>
      </form>
    </Modal>
  );
}
const hasModel = () => cfg.groq || cfg.gemini || cfg.deepseek;
const modelEnabled = (key) =>
  key === "qwen" ? cfg.groq : key === "deepseek" ? cfg.deepseek : cfg.gemini;
const autoBriefModel = (p) => {
  const last = p.rows.at(-1)?.version;
  if (last && cfg.models[last] && modelEnabled(last)) return last;
  const saved = localStorage.model;
  if (saved && cfg.models[saved] && modelEnabled(saved)) return saved;
  return cfg.deepseek ? "deepseek" : cfg.groq ? "qwen" : "gemini";
};
function ModelSelect({ persist }) {
  const saved = localStorage.model;
  return (
    <Dropdown
      name="version"
      aria-label="Language model"
      defaultValue={
        cfg.models[saved] && modelEnabled(saved)
          ? saved
          : cfg.groq
            ? "qwen"
            : cfg.deepseek
              ? "deepseek"
              : "gemini"
      }
      onValueChange={(next) => {
        if (persist) localStorage.model = next;
      }}
    >
      {Object.entries(cfg.models).map(([k, v]) => (
        <option value={k} key={k} disabled={!modelEnabled(k)}>
          {v}
        </option>
      ))}
    </Dropdown>
  );
}
function Skeleton({ dashboard = false }) {
  return (
    <div className="stack skeleton" role="status" aria-label="Loading" aria-busy="true">
      {dashboard && (
        <div className="metrics">
          {[1, 2, 3, 4].map((id) => <div className="card" key={id}><span /><span /></div>)}
        </div>
      )}
      <div className={dashboard ? "reports" : "stack"}>
        {(dashboard ? [1, 2] : [1]).map((id) => (
          <div className="card" key={id}>
            <span />
            {Array.from({ length: dashboard ? 5 : 3 }, (_, i) => <span key={i} />)}
          </div>
        ))}
      </div>
    </div>
  );
}

function useLiveWorkspace(refresh) {
  const [online, setOnline] = state(false);
  const current = useRef(refresh);
  current.current = refresh;
  effect(() => {
    const url = new URL("/api/live", import.meta.env.VITE_API_ORIGIN || location.origin);
    url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
    let socket, retry, stale, debounce;
    let delay = 1000;
    let stopped = false;
    let connectedBefore = false;
    function connect() {
      socket = new WebSocket(url);
      const watch = () => {
        clearTimeout(stale);
        stale = setTimeout(() => socket.close(), 55000);
      };
      watch();
      socket.onopen = () => socket.send(token || "");
      socket.onmessage = ({ data }) => {
        watch();
        const message = JSON.parse(data);
        if (message.event === "ready") {
          setOnline(true);
          delay = 1000;
          if (connectedBefore) current.current();
          connectedBefore = true;
        }
        if (message.event === "workspace" || message.event === "sync") {
          clearTimeout(debounce);
          debounce = setTimeout(() => current.current(), 250);
        }
        window.dispatchEvent(new CustomEvent("workspace-live", { detail: message }));
      };
      socket.onclose = () => {
        clearTimeout(stale);
        if (stopped) return;
        setOnline(false);
        retry = setTimeout(connect, delay);
        delay = Math.min(30000, delay * 2);
      };
    }
    connect();
    return () => {
      stopped = true;
      clearTimeout(retry);
      clearTimeout(stale);
      clearTimeout(debounce);
      socket.close();
    };
  }, []);
  return online;
}

function Analytics({ online }) {
  const [scores, S] = state(null),
    [error, E] = state("");
  effect(() => {
    function get() {
      api("scores")
        .then(S)
        .catch((e) => E(e.message));
    }
    get();
    function update({ detail }) {
      if (["scores", "sync"].includes(detail.event)) get();
    }
    window.addEventListener("workspace-live", update);
    const timer = !online && setInterval(get, 4000);
    return () => {
      clearInterval(timer);
      window.removeEventListener("workspace-live", update);
    };
  }, [online]);
  if (!scores) return error ? <p role="alert">{error}</p> : <Skeleton />;
  return (
    <>
      <p>
        10 synthetic calls · 36 manual signals. Detection matches type and turn
        once per signal and requires the correct follow-up owner. Strict F1 also checks subject, rupees and date.
        Field scores include missed signals with labelled values.
        Summary quality is unscored. These calls informed development.
      </p>
      {error}
      <div className="models">
        {Object.entries(cfg.models).map(([v, name]) => {
          let a = scores[v],
            ready = modelEnabled(v);
          return (
            <section key={v} className="card stack">
              <h3>{a?.model || name}</h3>
              {a?.total ? (
                <>
                  <strong className="big">{a.strictF1}%</strong>Strict F1
                  <progress max="100" value={a.strictF1} />
                  <div>Detection F1 · {a.f1}%</div>
                  {a.callAccuracy != null && (
                    <div>Exact call accuracy · {a.callAccuracy}%</div>
                  )}
                  <div>
                    Precision ·{" "}
                    {(
                      a.precision ?? (100 * a.hits) / Math.max(1, a.pred)
                    ).toFixed(1)}
                    %
                  </div>
                  <div>
                    Recall · {(a.recall ?? (100 * a.hits) / a.total).toFixed(1)}
                    %
                  </div>
                  {Object.entries(a.fields).map(([k, t]) => (
                    <div key={k}>
                      {k} · {t.join("/")}
                    </div>
                  ))}
                  <details>
                    <summary>Strict matches by call</summary>
                    {a.breakdown.map(([id, h, n, p]) => (
                      <p key={id}>
                        {id} · {h}/{n} · {p} predicted
                      </p>
                    ))}
                  </details>
                </>
              ) : (
                <p>
                  {a?.error ??
                    (a?.progress != null
                      ? "Evaluating " + a.progress + "/10"
                      : ready
                        ? "Ready to evaluate"
                        : "API key required")}
                </p>
              )}
              <button
                className="outline"
                disabled={!ready || a?.progress != null}
                onClick={() =>
                  api("scores", { version: v })
                    .then(S)
                    .catch((e) => E(e.message))
                }
              >
                Run 10 calls
              </button>
            </section>
          );
        })}
      </div>
    </>
  );
}

function Chart({ calls }) {
  let [period, P] = state(6);
  let months = Array.from({ length: period }, (_, i) => {
    let d = new Date((calls[0]?.call.date || today).slice(0, 7) + "-01T12:00");
    d.setMonth(d.getMonth() - period + 1 + i);
    let rows = calls.filter((x) =>
      x.call.date.startsWith(d.toLocaleDateString("sv-SE").slice(0, 7)),
    );
    return {
      month: d.toLocaleString("en", { month: "short" }),
      Calls: rows.length,
      "Follow-ups": rows
        .flatMap((x) => x.result.signals)
        .filter((s) => s.type === "follow_up").length,
    };
  });
  return (
    <section className="card chart">
      <div className="between wrap">
        <h2>Call activity</h2>
        <Dropdown
          aria-label="Chart range"
          value={period}
          onValueChange={(next) => P(Number(next))}
        >
          {[3, 6, 12].map((x) => (
            <option key={x} value={x}>
              {x} months
            </option>
          ))}
        </Dropdown>
      </div>
      <div className="legend row">
        <em /> Calls <em /> Follow-ups
      </div>
      <div style={{ height: 218 }}>
        <ResponsiveContainer>
          <AreaChart
            data={months}
            margin={{ left: -28, right: 14, top: 8, bottom: 0 }}
          >
            <CartesianGrid
              vertical={false}
              strokeDasharray="4 4"
              stroke="var(--line)"
            />
            <XAxis
              dataKey="month"
              tickMargin={10}
              axisLine={false}
              tickLine={false}
            />
            <YAxis axisLine={false} tickLine={false} allowDecimals={false} />
            <Tooltip
              contentStyle={{
                background: "var(--card)",
                borderRadius: 12,
                borderColor: "var(--line)",
              }}
            />
            {["Calls", "Follow-ups"].map((name, i) => {
              let color = i ? "#12b981" : "var(--brand)";
              return (
                <React.Fragment key={name}>
                  <defs>
                    <linearGradient id={"fill" + i} x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor={color} stopOpacity=".22" />
                      <stop offset="100%" stopColor={color} stopOpacity=".01" />
                    </linearGradient>
                  </defs>
                  <Area
                    isAnimationActive={false}
                    type="monotone"
                    dataKey={name}
                    stroke={color}
                    strokeWidth={2.6}
                    fill={"url(#fill" + i + ")"}
                    dot={{ r: 3.5, fill: "var(--card)", strokeWidth: 2 }}
                  />
                </React.Fragment>
              );
            })}
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </section>
  );
}
function UploadStatus({ job, remove, ready, open, online }) {
  const [status, setStatus] = state({ stage: "Reading file" });
  const onReady = useRef(ready);
  const finished = useRef(false);
  onReady.current = ready;
  effect(() => {
    let stopped = false;
    let timer;
    async function poll() {
      if (finished.current || stopped) return;
      clearTimeout(timer);
      try {
        const next = await api("uploads/" + job.id, null, AbortSignal.timeout(20000));
        if (stopped || finished.current) return;
        finished.current = !!(next.result || next.error);
        setStatus(next);
        if (next.result) return onReady.current(next.result);
        if (next.error) return;
      } catch (error) {
        if (stopped || finished.current) return;
        if (error.status === 404) return setStatus({ error: error.message });
        setStatus({ stage: "Reconnecting to check progress…" });
        timer = setTimeout(poll, 3000);
        return;
      }
      if (!online) timer = setTimeout(poll, 2000);
    }
    function update({ detail }) {
      if (finished.current) return;
      if (detail.event === "sync") return poll();
      if (detail.event !== "upload" || detail.job !== job.id) return;
      if (detail.finished) return poll();
      setStatus({ stage: detail.stage });
    }
    window.addEventListener("workspace-live", update);
    poll();
    return () => {
      stopped = true;
      clearTimeout(timer);
      window.removeEventListener("workspace-live", update);
    };
  }, [job.id, online]);
  const { stage, result, error } = status;
  const clips = stage?.match(/clip (\d+) of (\d+)/);
  return (
    <section className="card row upload-status">
      <div>
        <strong>{job.name || "Call upload"}</strong>
        <small role="status">
          {error || (result ? (result.key ? "Ready for review" : "Call saved") : stage)}
        </small>
        {!result && !error && (
          <progress aria-label="Call processing" value={clips ? Number(clips[1]) - 1 : undefined}
            max={clips ? Number(clips[2]) : 1} />
        )}
      </div>
      {result && (
        <button className="outline" onClick={() => open(result)}>
          {result.key ? "Review" : "View call"}
        </button>
      )}
      {(error || (result && !result.key)) && (
        <button aria-label="Dismiss upload" onClick={remove}><X /></button>
      )}
    </section>
  );
}

function Workspace({ user }) {
  const storageKey = "call-uploads:" + (user?.id || "local");
  const [uploads, setUploads] = state(() =>
    JSON.parse(sessionStorage.getItem(storageKey) || "[]").map((id) => ({ id })),
  );
  effect(() => {
    sessionStorage.setItem(storageKey, JSON.stringify(uploads.map((job) => job.id)));
  }, [uploads, storageKey]);
  function removeUpload(id) {
    setUploads((jobs) => jobs.filter((job) => job.id !== id));
  }
  let [people, Data] = state(null),
    [page, Page] = state(0),
    [modal, M] = state(null),
    [query, Q] = state(""),
    [sort, S] = state("Latest call"),
    [filter, F] = state("Outstanding"),
    [error, E] = state(""),
    [signOutError, setSignOutError] = state(""),
    [drawer, D] = state(false),
    [collapse, C] = state(
      innerWidth < 1200 || localStorage.collapsed === "true",
    ),
    [theme, H] = state(localStorage.theme || "Light"),
    [accent, A] = state(localStorage.accent || "Sunset Amber");
  const loading = useRef(false);
  const refreshAgain = useRef(false);
  const online = useLiveWorkspace(refresh);
  const accents = {
    "Ocean Blue": "#1a6dff",
    "Emerald Green": "#07865e",
    "Royal Violet": "#7945e7",
    "Sunset Amber": "#b45a00",
    "Crimson Rose": "#d22959",
    "Cambridge Gold": "#f2b718",
  };
  const dark =
    theme === "Dark" ||
    (theme === "System" && matchMedia("(prefers-color-scheme:dark)").matches);
  effect(() => {
    document.documentElement.className = dark ? "dark" : "";
    document.documentElement.style.setProperty("--brand", accents[accent]);
    document.documentElement.dataset.accent = accent;
    localStorage.theme = theme;
    localStorage.accent = accent;
  }, [theme, accent]);
  async function refresh() {
    if (loading.current) {
      refreshAgain.current = true;
      return;
    }
    loading.current = true;
    E("");
    const signal = AbortSignal.timeout(30000);
    try {
      const requestToken = token;
      try {
        Data(await api("data", undefined, signal));
      } catch (error) {
        if (!client || error.status !== 401) throw error;
        if (token === requestToken) {
          const { data, error: refreshError } = await client.auth.refreshSession();
          if (refreshError || !data.session) throw error;
        }
        Data(await api("data", undefined, signal));
      }
    } catch (e) {
      E(
        e.status === 401
          ? "Your session could not be verified. Sign out and sign in again, or try once more."
          : "The workspace could not load. Please try again.",
      );
    } finally {
      loading.current = false;
      if (refreshAgain.current) {
        refreshAgain.current = false;
        refresh();
      }
    }
  }
  async function signOut() {
    setSignOutError("");
    try {
      const { error } = await client.auth.signOut({ scope: "local" });
      if (error && token) setSignOutError("Could not sign out. Please try again.");
    } catch {
      if (token) setSignOutError("Could not sign out. Please try again.");
    }
  }
  effect(() => {
    refresh();
  }, []);
  function go(n) {
    Page(n);
    D(false);
    Q("");
    F("Outstanding");
    window.scrollTo(0, 0);
  }
  effect(() => {
    function key(e) {
      if (modal || ["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName))
        return;
      if (e.key === "Escape") D(false);
      if (e.key === "k" && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        go(1);
        setTimeout(() => document.querySelector("[type=search]")?.focus(), 50);
      } else if (!e.ctrlKey && !e.metaKey && !e.altKey) {
        if (e.key === "n" && people) M("add");
        if (e.key === "d") go(0);
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [modal, people]);
  const recoveryActions = (
    <div className="row wrap">
      <button className="outline" onClick={refresh}>Retry</button>
      {client && (
        <button className="primary" onClick={signOut}><LogOut /> Sign out</button>
      )}
    </div>
  );
  const investors = people ?? [];
  let calls = investors
    .flatMap((p) => p.rows.map((r) => ({ ...r, p })))
    .sort((a, b) => b.call.date.localeCompare(a.call.date));
  let tasks = investors
    .flatMap((p) => p.tasks.map((t) => ({ ...t, p })))
    .sort((a, b) => (a.timeframe || "z").localeCompare(b.timeframe || "z")),
    open = tasks.filter(active),
    over = open.filter(late),
    signals = calls.flatMap((x) => x.result.signals);
  const match = (p) =>
    (p.name + " " + p.id).toLowerCase().includes(query.toLowerCase());
  let list = investors
    .filter(match)
    .sort((a, b) =>
      sort === "Name A–Z"
        ? a.name.localeCompare(b.name)
        : sort === "Most calls"
          ? b.rows.length - a.rows.length
          : sort === "Open promises"
            ? b.tasks.filter(active).length - a.tasks.filter(active).length
            : b.rows.at(-1).call.date.localeCompare(a.rows.at(-1).call.date),
    );
  let filtered = tasks.filter(
    (t) =>
      match(t.p) &&
      (filter === "All" ||
        (filter === "Outstanding"
          ? active(t)
          : filter === "Overdue"
            ? late(t)
            : filter === "Review"
              ? t.status === "Likely done"
              : filter === "Done"
                ? t.status === "Done"
                : active(t) && t.subject === filter.toLowerCase())),
  );
  let chosen = investors.find((p) => p.id === modal?.id);
  async function toggle(t) {
    try {
      await api("done", { call: t.call, id: t.id, done: t.status !== "Done" });
      await refresh();
    } catch (e) {
      E(e.message);
    }
  }
  const nav = pages.map((x, i) => {
    let I = icons[i];
    return (
      <button
        aria-current={page === i ? "page" : undefined}
        className={page === i ? "primary" : ""}
        key={x}
        title={x}
        aria-label={x}
        onClick={() => go(i)}
      >
        <I />
        <span>{x}</span>
        {i === 2 && !!open.length && <sup>{open.length}</sup>}
      </button>
    );
  });
  const themeBtn = (
    <button
      aria-label="Toggle theme"
      onClick={() => H(dark ? "Light" : "Dark")}
    >
      {dark ? <Sun /> : <Moon />}
    </button>
  );
  const bell = (
    <button
      className="bell"
      aria-label="Overdue promises"
      onClick={() => {
        go(2);
        F("Overdue");
      }}
    >
      <Bell />
      {over.length > 0 && <em />}
    </button>
  );
  const add = (
    <button
      className="primary add"
      aria-label="Add call"
      onClick={() => M("add")}
    >
      <Plus />
      <span>Add call</span>
    </button>
  );
  const all = (n) => (
    <button className="link" onClick={() => go(n)}>
      View all <ArrowRight />
    </button>
  );
  return (
    <div className={(collapse ? "compact " : "") + (drawer ? "drawer" : "")}>
      <header>
        <Brand />
        {themeBtn}
        {bell}
        <button aria-label="Menu" onClick={() => D(true)}>
          <Menu />
        </button>
      </header>
      {drawer && <div className="shade" onClick={() => D(false)} />}
      <aside>
        <div className="between sidebar-heading">
          <Brand />
          <button
            aria-label={collapse ? "Expand sidebar" : "Collapse sidebar"}
            aria-expanded={!collapse}
            className="collapse"
            onClick={() => {
              C(!collapse);
              localStorage.collapsed = !collapse;
            }}
          >
            {collapse ? <PanelLeftOpen /> : <PanelLeftClose />}
          </button>
        </div>
        <small>WORKSPACE</small>
        <nav>{nav}</nav>
        <footer>
          <div className="row profile">
            <i className="blue">
              {" "}
              {user
                ? (user.app_metadata.username || user.email)[0].toUpperCase()
                : "LC"}
            </i>
            <span>
              <b>
                {user?.app_metadata.username ||
                  user?.email ||
                  "Local counsellor"}
              </b>
              <small>{user ? "Counsellor" : "Demo workspace"}</small>
            </span>
            {client && (
              <button
                aria-label="Sign out"
                onClick={signOut}
              >
                <LogOut />
              </button>
            )}
          </div>
        </footer>
      </aside>
      <nav className="dock">{nav}</nav>
      <main className="work">
        <div className="stack container">
          <div className="between heading">
            <div>
              <h1>{pages[page]}</h1>
              <p>
                {
                  [
                    "Your investor calls and commitments at a glance.",
                    "Review call history and prepare for your next conversation.",
                    "Track promises made by you and your investors.",
                    "Compare extraction versions against manual labels.",
                    "Manage workspace appearance and extraction preferences.",
                  ][page]
                }
              </p>
            </div>
            <div className="row tools">
              {themeBtn}
              {bell}
              {people && page < 3 && add}
            </div>
          </div>
          {uploads.map((job) => (
            <UploadStatus
              online={online}
              key={job.id}
              job={job}
              remove={() => removeUpload(job.id)}
              ready={(result) => {
                if (result.key) {
                  M((current) => current ?? { review: result });
                } else {
                  refresh();
                }
              }}
              open={async (result) => {
                if (result.key) return M({ review: result });
                await refresh();
                M({ id: result.id, call: result.call });
                removeUpload(job.id);
              }}
            />
          ))}
          {error && (
            <section className="card stack">
              <p role="alert">{error}</p>
              {recoveryActions}
            </section>
          )}
          {signOutError && <p role="alert">{signOutError}</p>}
          {!people && !error && page < 3 && <Skeleton dashboard={page === 0} />}
          {people && page === 0 && (
            <>
              {!people.length && (
                <section className="card between wrap">
                  <div>
                    <h2>Start your workspace</h2>
                    <p>
                      Add a call or explore six synthetic investor histories.
                    </p>
                  </div>
                  <button
                    className="outline"
                    onClick={async (e) => {
                      e.currentTarget.disabled = true;
                      try {
                        await api("samples", {});
                        await refresh();
                      } catch (err) {
                        E(err.message);
                      }
                    }}
                  >
                    Import 10 sample calls
                  </button>
                </section>
              )}
              <div className="metrics">
                {[
                  [
                    "Investors",
                    people.length,
                    Users,
                    "blue",
                    1,
                    "Investor profiles",
                  ],
                  [
                    "Total calls",
                    calls.length,
                    PhoneCall,
                    "green",
                    1,
                    "Calls processed",
                  ],
                  [
                    "Open follow-ups",
                    open.length,
                    CalendarClock,
                    "orange",
                    2,
                    over.length + " past date",
                  ],
                  [
                    "Signals captured",
                    signals.length,
                    AudioLines,
                    "purple",
                    3,
                    signals.filter((x) => x.type === "goal").length +
                    " goals identified",
                  ],
                ].map(([name, n, I, color, to, hint]) => (
                  <button
                    className={"card metric " + color}
                    key={name}
                    onClick={() => go(to)}
                  >
                    <div>
                      <span>{name}</span>
                      <strong className="big">{n}</strong>
                      <small>{hint}</small>
                    </div>
                    <i className={color}>
                      <I />
                    </i>
                  </button>
                ))}
              </div>
              <div className="reports">
                <Chart calls={calls} />
                <section className="card next">
                  <div className="between">
                    <h2>Follow-up queue</h2>
                    {all(2)}
                  </div>
                  {open.slice(0, 4).map((t) => (
                    <button
                      key={t.call + t.index}
                      onClick={() => M({ id: t.p.id, call: t.call })}
                    >
                      <Person p={t.p} sub={t.summary} />
                      <span className={"pill " + (late(t) ? "red" : "blue")}>
                        {fmt(t.timeframe, false)}
                      </span>
                    </button>
                  ))}
                  {!open.length && <p>No outstanding promises</p>}
                </section>
              </div>
              <section className="card ledger">
                <div className="between">
                  <h2>Recent calls</h2>
                  {all(1)}
                </div>
                <div className="line labels">
                  <span>Investor</span>
                  <span>Call date</span>
                  <span>Signals</span>
                  <span>Follow-ups</span>
                  <span />
                </div>
                {calls.slice(0, 6).map(({ call: c, result: r, p }) => (
                  <button
                    className="line"
                    key={c.call_id}
                    onClick={() => M({ id: p.id, call: c.call_id })}
                  >
                    <Person p={p} sub={c.call_id} />
                    <span>{fmt(c.date)}</span>
                    <div className="row wrap">
                      {Object.entries(types).map(
                        ([k, [n, I, color]]) =>
                          r.signals.some((s) => s.type === k) && (
                            <i className={color} key={k} title={n}>
                              <I />
                            </i>
                          ),
                      )}
                    </div>
                    <span>
                      {r.signals.filter((s) => s.type === "follow_up").length}{" "}
                      promised
                    </span>
                    <ChevronRight />
                  </button>
                ))}
                {!calls.length && <p>Add your first call to get started.</p>}
              </section>
            </>
          )}
          {people && (page === 1 || page === 2) && (
            <>
              <div className="row wrap filter">
                <label className="search">
                  <Search />
                  <input
                    type="search"
                    placeholder="Search investor name or ID"
                    value={query}
                    onChange={(e) => Q(e.target.value)}
                  />
                </label>
                <Dropdown
                  aria-label={page === 1 ? "Sort" : "Filter"}
                  value={page === 1 ? sort : filter}
                  onValueChange={page === 1 ? S : F}
                >
                  {(page === 1
                    ? ["Latest call", "Name A–Z", "Most calls", "Open promises"]
                    : [
                      "Outstanding",
                      "Overdue",
                      "Counsellor",
                      "Investor",
                      "Review",
                      "Done",
                      "All",
                    ]
                  ).map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </Dropdown>
              </div>
              {page === 1 ? (
                <section className="card ledger">
                  <div className="line labels">
                    <span>Investor</span>
                    <span>Calls</span>
                    <span>Last call</span>
                    <span>Follow-ups</span>
                    <span />
                  </div>
                  {list.map((p) => (
                    <button
                      className="line"
                      key={p.id}
                      onClick={() => M({ id: p.id })}
                    >
                      <Person p={p} />
                      <span>{p.rows.length} calls</span>
                      <span>{fmt(p.rows.at(-1).call.date)}</span>
                      <span>{p.tasks.filter(active).length} outstanding</span>
                      <ChevronRight />
                    </button>
                  ))}
                  {!list.length && <p>No matching investors.</p>}
                </section>
              ) : (
                <div className="tasks">
                  {filtered.map((t) => (
                    <div className="card stack" key={t.call + t.index}>
                      <button
                        className="between"
                        onClick={() => M({ id: t.p.id })}
                      >
                        <Person p={t.p} />
                        <ArrowUpRight />
                      </button>
                      <Signal p={t.p} s={t} toggle={toggle} />
                    </div>
                  ))}
                  {!filtered.length && "No matching follow-ups."}
                </div>
              )}
            </>
          )}
          {page === 3 && <Analytics online={online} />}
          {page === 4 && (
            <div className="tasks">
              <section className="card stack">
                <h2>Appearance</h2>
                <Tabs
                  items={["Light", "Dark", "System"]}
                  value={["Light", "Dark", "System"].indexOf(theme)}
                  set={(i) => H(["Light", "Dark", "System"][i])}
                />
                <label>
                  Accent
                  <Dropdown
                    aria-label="Accent"
                    value={accent}
                    onValueChange={A}
                  >
                    {Object.keys(accents).map((x) => (
                      <option key={x} value={x}>
                        <span
                          className="swatch"
                          aria-hidden="true"
                          style={{ backgroundColor: accents[x] }}
                        />
                        {x}
                      </option>
                    ))}
                  </Dropdown>
                </label>
                <label>
                  Default extraction
                  <ModelSelect persist />
                </label>
              </section>
              <section className="card stack">
                <h2>Connections</h2>
                {[
                  ["Supabase", cfg.url],
                  ["Gemini Flash", cfg.gemini],
                  ["Groq · Whisper & Qwen", cfg.groq],
                  ["DeepSeek", cfg.deepseek],
                ].map(([name, on]) => (
                  <div className="between" key={name}>
                    {name}
                    <span className={"pill " + (on ? "green" : "orange")}>
                      {on ? "Configured" : "Not configured"}
                    </span>
                  </div>
                ))}
                <small>
                  {cfg.url
                    ? "Private account. Audio clips are stored in Supabase."
                    : "Local demo uses SQLite without authentication. Use synthetic data only."}{" "}
                  Configure server keys in .env and restart.
                </small>
              </section>
            </div>
          )}
        </div>
      </main>
      {chosen && (
        <Brief
          p={chosen}
          initial={modal.call}
          close={() => M(null)}
          refresh={refresh}
        />
      )}
      {people && (modal === "add" || modal?.review) && (
        <UploadCall
          people={people}
          review={modal.review}
          start={(id, name) => {
            setUploads((jobs) => [...jobs, { id, name }]);
            M(null);
          }}
          close={() => M(null)}
          finish={async (id) => {
            removeUpload(modal.review.key);
            await refresh();
            M({ id, call: modal.review.call });
          }}
        />
      )}
    </div>
  );
}
const root = createRoot(document.querySelector("#root"));
api("config")
  .then((c) => {
    cfg = {
      ...c,
      models: {
        gemini: c.models.gemini,
        qwen: c.models.qwen,
        deepseek: c.models.deepseek,
      },
    };
    if (c.url) {
      client = createClient(c.url, c.key);
      client.auth.onAuthStateChange((_, s) => {
        token = s?.access_token;
        root.render(
          s?.user.app_metadata.username ? (
            <Workspace key={s.user.id} user={s.user} />
          ) : (
            <Auth />
          ),
        );
      });
    } else root.render(<Workspace />);
  })
  .catch((e) => root.render(<p>{e.message}</p>));
