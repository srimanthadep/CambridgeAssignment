import React, { useState as state, useEffect as effect, useMemo, useRef } from "react";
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
  Trash2,
  ArrowUpRight,
  SlidersHorizontal,
} from "lucide-react";
import "@fontsource/inter/400.css";
import "@fontsource/inter/500.css";
import "@fontsource/inter/600.css";
import "@fontsource/inter/700.css";
import "./style.css";
let cfg, client, token;
const ActivityChart = React.lazy(() => import("./ActivityChart"));
const pages = ["Dashboard", "Investors", "Follow-ups", "Settings"],
  icons = [
    LayoutDashboard,
    Users,
    CalendarClock,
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
// Renews an expired session once, then repeats the request.
async function signedApi(path, body, timeout = 30000) {
  const requestToken = token;
  try {
    return await api(path, body, AbortSignal.timeout(timeout));
  } catch (error) {
    if (!client || error.status !== 401) throw error;
    if (token === requestToken) {
      const { data, error: refreshError } = await client.auth.refreshSession();
      if (refreshError || !data.session) throw error;
    }
    return api(path, body, AbortSignal.timeout(timeout));
  }
}
// Every edit sent this way gives the same result when repeated, so a dropped connection is retried.
async function sendEdit(path, body) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await signedApi(path, body);
    } catch (error) {
      if (error.status === 404 && body.action?.startsWith("delete_")) return;
      const permanent = error.status && error.status < 500 && error.status !== 429;
      if (permanent || attempt === 2) throw error;
      await new Promise((done) => setTimeout(done, 1000 * 3 ** attempt));
    }
  }
}
// What the server will return after an edit, so the screen can show it before the save finishes.
function applyEdit(people, path, body) {
  const signals = (row, change) => ({
    ...row,
    result: { ...row.result, signals: change(row.result.signals) },
  });
  if (path === "done") {
    return people.map((p) => ({
      ...p,
      rows: p.rows.map((r) =>
        r.call.call_id !== body.call
          ? r
          : { ...r, done: [...r.done.filter((id) => id !== body.id), ...(body.done ? [body.id] : [])] },
      ),
      tasks: p.tasks.map((t) =>
        t.call !== body.call || t.id !== body.id
          ? t
          : { ...t, status: body.done ? "Done" : "Open", update: undefined },
      ),
    }));
  }
  if (body.action === "delete_investor") return people.filter((p) => p.id !== body.id);
  return people.flatMap((p) => {
    const affected =
      body.action === "rename_investor"
        ? p.id === body.id
        : p.rows.some((r) => r.call.call_id === body.call);
    if (!affected) return p;
    const rows = p.rows
      .filter((r) => body.action !== "delete_call" || r.call.call_id !== body.call)
      .map((r) => {
        if (body.action === "rename_investor")
          return { ...r, call: { ...r.call, investor_name: body.name.trim() } };
        if (r.call.call_id !== body.call) return r;
        if (body.action === "edit_call") return { ...r, call: { ...r.call, date: body.date } };
        if (body.action === "edit_signal")
          return signals(r, (all) =>
            all.map((s) => (s.id === body.signal_id ? { ...body.signal, id: s.id } : s)),
          );
        return {
          ...signals(r, (all) => all.filter((s) => s.id !== body.signal_id)),
          done: r.done.filter((id) => id !== body.signal_id),
        };
      })
      .sort((a, b) => {
        const [x, y] = [a, b].map((r) => r.call.date + r.call.call_id);
        return x < y ? -1 : x > y ? 1 : 0;
      });
    if (!rows.length) return [];
    const item = (r, s, index) => ({ ...s, ...s.evidence, call: r.call.call_id, index });
    const has = (e) => !e || rows.some((r) => r.call.call_id === e.call);
    const cited = (s) => has(s) && has(s.before);
    // The saved comparison stays until a new call arrives. It only loses what cites something deleted.
    return {
      ...p,
      name: rows.at(-1).call.investor_name,
      rows,
      brief_outdated: p.brief_ready && (p.brief_outdated || body.action !== "rename_investor"),
      overview: p.overview.filter(cited),
      changes: p.changes.filter(cited),
      current: p.current.flatMap((old) => {
        const r = rows.find((x) => x.call.call_id === old.call);
        const index = r ? r.result.signals.findIndex((s) => s.id === old.id) : -1;
        const s = r?.result.signals[index];
        return s && s.type !== "follow_up" ? [item(r, s, index)] : [];
      }),
      tasks: rows.flatMap((r) =>
        r.result.signals.flatMap((s, index) => {
          if (s.type !== "follow_up") return [];
          const old = p.tasks.find((t) => t.call === r.call.call_id && t.id === s.id);
          const update = has(old?.update) ? old?.update : undefined;
          const status = r.done.includes(s.id) ? "Done" : update ? old.status : "Open";
          return [{ ...item(r, s, index), status, update }];
        }),
      ),
    };
  });
}
const clips = new Map();
function loadClip(path) {
  if (!clips.has(path)) {
    const loading = api(path);
    clips.set(path, loading);
    loading.catch(() => clips.delete(path));
  }
  return clips.get(path);
}
// Investor data stays in this tab only, and goes when the tab closes or the user signs out.
const workspaceKey = (user) => "workspace:" + (user?.id || "local");
function recallWorkspace(user) {
  const saved = JSON.parse(sessionStorage.getItem(workspaceKey(user)) || "null");
  return saved?.build === import.meta.url ? saved.people : null; // A new release may expect different data.
}
function forgetWorkspace() {
  for (const key of Object.keys(sessionStorage))
    if (key.startsWith("workspace:")) sessionStorage.removeItem(key);
  for (const clip of clips.values()) clip.then(URL.revokeObjectURL, () => {});
  clips.clear();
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
    return () => audio.pause();
  }, []);
  async function toggle() {
    const audio = ref.current;
    if (!audio.paused) return audio.pause();
    if (status !== "ready") {
      setStatus("loading");
      try {
        const src = await loadClip(path);
        if (!audio.isConnected) return;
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
          onPointerEnter={() => loadClip(path).catch(() => {})}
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
function Change({ p, s, date }) {
  const label = s.label || (s.before ? "Updated" : "New");
  const [tone, Icon] = /objection|concern|risk/i.test(label)
    ? ["orange", TriangleAlert]
    : /amount|budget|goal|destination|timeline/i.test(label)
      ? ["blue", Target]
      : /life|family|retir/i.test(label)
        ? ["purple", CalendarDays]
        : ["green", CalendarClock];
  const sameCall = s.before?.call === s.call;
  const beforeDate = p.rows.find((x) => x.call.call_id === s.before?.call)?.call.date;
  const now = s.after_value || s.summary;
  // Long values get smaller type, because a crossed-out paragraph in bold is hard to read. Both sides match.
  const size = Math.max(now.length, s.before_value?.length || 0) > 32 ? "change-long" : "change-short";
  return (
    <li className="card change">
      <span className={tone + " pill"}>
        <Icon />
        {label}
      </span>
      <div className="change-diff">
        {s.before && (
          <>
            <div className="change-side change-before">
              <small>Before · {sameCall ? "earlier in this call" : fmt(beforeDate)}</small>
              {s.before_value ? (
                <del className={size}>{s.before_value}</del>
              ) : (
                <q className="change-long">{s.before.quote}</q>
              )}
            </div>
            <span className="change-arrow">
              <ArrowRight aria-label="changed to" />
            </span>
          </>
        )}
        <div className="change-side change-after">
          <small>{s.before ? "Now" : "New"} · {fmt(date)}</small>
          <b className={size}>{now}</b>
        </div>
      </div>
      {s.after_value && <p>{s.summary}</p>}
      <details className="evidence">
        <summary>
          <MessageSquareQuote />
          <span>{s.before ? "Compare quotes" : "Show quote"}</span>
          <ChevronDown className="evidence-chevron" />
        </summary>
        <div className="change-quotes">
          {[s.before, s].filter(Boolean).map((source, index) => {
            const audio = p.rows.find((x) => x.call.call_id === source.call)?.audio;
            return (
              <div className="evidence-body" key={index}>
                <small>{s.before && (index ? "Now · " : "Before · ")}Turn {source.turn}</small>
                <blockquote>“{source.quote}”</blockquote>
                {audio && <Clip id={audio} turn={source.turn} />}
              </div>
            );
          })}
        </div>
      </details>
    </li>
  );
}
function Changes({ p }) {
  // Newest call first, so the latest news is what a counsellor reads before dialling.
  return p.rows
    .slice()
    .reverse()
    .map(({ call }) => {
      const items = p.changes.filter((s) => s.call === call.call_id);
      return (
        items.length > 0 && (
          <section className="changes" key={call.call_id}>
            <div className="between">
              <h3>{fmt(call.date)}</h3>
              <small>
                {items.length} {items.length === 1 ? "change" : "changes"}
              </small>
            </div>
            <ol>
              {items.map((s, i) => (
                <Change key={s.turn + "-" + i} p={p} s={s} date={call.date} />
              ))}
            </ol>
          </section>
        )
      );
    });
}
function Brief({ p, close, refresh, initial, draft, save, saved }) {
  let [tab, T] = state(initial ? 1 : 0),
    [call, C] = state(initial || p.rows.at(-1).call.call_id),
    [msg, M] = state(""),
    [generating, G] = state(false),
    [editing, Edit] = state(draft || null);
  const r = p.rows.find((x) => x.call.call_id === call) || p.rows.at(-1);
  const comparing = generating || p.comparing;
  async function runBrief(version) {
    M("");
    G(true);
    try {
      await saved();
      await api("brief", { id: p.id, version });
      await refresh();
    } catch (error) {
      M(error.message);
    } finally {
      G(false);
    }
  }
  // The server announces the end of a comparison. This covers a lost live connection.
  effect(() => {
    if (!p.comparing) return;
    const timer = setInterval(refresh, 5000);
    return () => clearInterval(timer);
  }, [p.comparing]);
  const outdated = p.brief_outdated && !comparing && (
    <small role="status">
      Calls were edited after this comparison. Choose Regenerate brief on the Brief tab to include the edits.
    </small>
  );
  const render = (s, i) => (
    <Signal
      key={s.call + "-" + s.turn + i}
      p={p}
      s={s}
      edit={Edit}
      toggle={(s) => save("done", { call: s.call, id: s.id, done: s.status !== "Done" })}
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
      <button className="primary" disabled={comparing || !hasModel()}>
        {comparing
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
          save={(body) => {
            Edit(null);
            save("manage", body);
            if (["delete_investor", "delete_call"].includes(body.action)) close();
          }}
        />
      )}
      {tab === 0 && (
        <>
          {briefForm}
          {outdated}
          {comparing && <Skeleton />}
          {!comparing && !p.brief_ready && (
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
          <Dropdown aria-label="Recent calls" value={r.call.call_id} onValueChange={C}>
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
                onClick={() => Edit({ kind: "call", call: r.call.call_id })}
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
                      await saved();
                      await api("reprocess", { call: r.call.call_id, version });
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
            render({ ...s, ...s.evidence, call: r.call.call_id }, i),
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
          <>
            {outdated}
            {p.changes.length ? (
              <Changes p={p} />
            ) : (
              <div className="card changes-empty">
                <b>No changes detected between calls</b>
                <small>
                  All {p.rows.length} calls align with the previous plan and goals.
                </small>
              </div>
            )}
          </>
        ) : comparing ? (
          <>
            <small role="status">Comparing calls for changes…</small>
            <Skeleton />
          </>
        ) : !hasModel() ? (
          <div className="card changes-empty">
            <b>No extraction model configured</b>
            <small>Add an API key in .env to automatically compare calls.</small>
          </div>
        ) : (
          <div className="card changes-empty">
            <b>These calls haven’t been compared yet</b>
            <small>
              This normally happens when a call is saved. Compare them once and the result is kept until the next call.
            </small>
            <button className="primary" onClick={() => runBrief(defaultModel())}>
              Compare calls
            </button>
          </div>
        ))}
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

function validTimeframe(value) {
  if (!/^\d{4}(-\d{2}(-\d{2})?)?$/.test(value)) return false;
  const day = (value + "-01-01").slice(0, 10);
  const parsed = new Date(day + "T00:00:00Z");
  return !isNaN(parsed) && parsed.toISOString().slice(0, 10) === day;
}
function ManageEditor({ item, person, close, save }) {
  const [error, setError] = state("");
  const isInvestor = item.kind === "investor";
  const isCall = item.kind === "call";
  const row = person.rows.find(
    (r) => r.call.call_id === (item.call || item.call_id),
  );
  // Kept from opening, so a background refresh cannot swap or remove the signal being edited.
  const [original] = state(() => item.draft || row?.result.signals.find((s) => s.id === item.id));
  function submit(event, remove = false) {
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
    // Checked here because the dialog closes before the server replies.
    if (!remove && isInvestor && !payload.name.trim()) return setError("Enter an investor name.");
    if (payload.signal) {
      const { evidence, timeframe } = payload.signal;
      const turn = row?.call.turns.find((t) => t.turn === evidence.turn);
      if (!turn?.text.includes(evidence.quote) || !evidence.quote.trim())
        return setError(`The quote must match turn ${evidence.turn} word for word`);
      if (timeframe && !validTimeframe(timeframe))
        return setError("Use a real date as YYYY, YYYY-MM or YYYY-MM-DD.");
    }
    save(payload);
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
            className="danger"
            onClick={() => submit(null, true)}
          >
            <Trash2 />
            Delete {isInvestor ? "investor" : isCall ? "call" : "signal"}
          </button>
          <button className="primary">Save changes</button>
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

function UploadCall({ people, close, confirm, start, review }) {
  let [id, I] = state(""),
    [pending, P] = state(review || null),
    [vals, V] = state(() => review ? review.vals || review.reviews.map(() => "") : []),
    [error, E] = state(""),
    [busy, B] = state(false),
    [file, setFile] = state(null);
  const json = callFileExtension(file) === "json";
  async function submit(e) {
    e.preventDefault();
    if (!pending && !file) return E("Choose a recording or transcript first.");
    if (pending) return confirm({ ...pending, vals });
    E("");
    B(true);
    try {
      const form = new FormData(e.currentTarget);
      form.set("file", file);
      const { job } = await api("uploads", form);
      start(job, file.name);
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
const defaultModel = () =>
  [localStorage.model, "deepseek", "qwen", "gemini"].find((k) => cfg.models[k] && modelEnabled(k));
function ModelSelect({ persist }) {
  return (
    <Dropdown
      name="version"
      aria-label="Language model"
      defaultValue={defaultModel()}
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
        <React.Suspense fallback={null}>
          <ActivityChart months={months} />
        </React.Suspense>
      </div>
    </section>
  );
}
function UploadStatus({ job, remove, ready, open, online, loaded }) {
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
  const { stage, result, error } = job.saving
    ? { stage: "Saving reviewed call" }
    : job.saved
      ? { result: job.saved }
      : job.review
        ? { result: loaded(job.review.call) ? { id: job.review.id, call: job.review.call } : job.review }
        : status;
  const clips = stage?.match(/clip (\d+) of (\d+)/);
  return (
    <section className="card row upload-status">
      <div>
        <strong>{job.name || "Call upload"}</strong>
        <small role="status">
          {error || (result ? (result.key ? job.failure || "Ready for review" : "Call saved") : stage)}
        </small>
        {!result && !error && (
          <progress aria-label="Call processing" value={clips ? Number(clips[1]) - 1 : undefined}
            max={clips ? Number(clips[2]) : 1} />
        )}
      </div>
      {result && (
        <button
          className="outline"
          disabled={!result.key && !loaded(result.call)}
          onClick={() => open(result)}
        >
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
    sessionStorage.setItem(storageKey, JSON.stringify(uploads.filter((job) => !job.saved).map((job) => job.id)));
  }, [uploads, storageKey]);
  function removeUpload(id) {
    setUploads((jobs) => jobs.filter((job) => job.id !== id));
  }
  // `base` is the last confirmed data. Edits still being saved are drawn on top, so a failed one simply lifts off.
  const [base, setBase] = state(() => recallWorkspace(user));
  const [pending, setPending] = state([]);
  const [failures, setFailures] = state([]);
  const people = useMemo(
    () => base && pending.reduce((data, edit) => applyEdit(data, edit.path, edit.body), base),
    [base, pending],
  );
  const saves = useRef({ last: Promise.resolve(), running: 0, version: 0 }).current;
  let [page, Page] = state(0),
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
  const live = useRef(online);
  live.current = online;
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
    if (loading.current || saves.running) {
      refreshAgain.current = true;
      return;
    }
    loading.current = true;
    const version = saves.version;
    try {
      const data = await signedApi("data");
      // An edit made meanwhile is missing from this copy, so fetch again rather than undo it on screen.
      if (saves.version !== version) refreshAgain.current = true;
      else setBase(data);
      E("");
    } catch (e) {
      E(
        e.status === 401
          ? "Your session could not be verified. Sign out and sign in again, or try once more."
          : "The workspace could not load. Please try again.",
      );
    } finally {
      loading.current = false;
      catchUp();
    }
  }
  function catchUp() {
    if (!refreshAgain.current || saves.running) return;
    refreshAgain.current = false;
    refresh();
  }
  // Shows the edit now and saves it in the background, one at a time and in order.
  function save(path, body) {
    const edit = { path, body, person: people.find((p) =>
      p.id === body.id || p.rows.some((r) => r.call.call_id === body.call)) };
    saves.running++;
    saves.version++;
    setPending((edits) => [...edits, edit]);
    saves.last = saves.last.then(async () => {
      try {
        await sendEdit(path, body);
        setBase((data) => applyEdit(data, path, body));
      } catch (error) {
        setFailures((all) => [...all, { ...edit, error }]);
        refreshAgain.current = true;
      }
      setPending((edits) => edits.filter((x) => x !== edit));
      saves.running--;
      if (!live.current) refreshAgain.current = true; // Otherwise the server announces the change.
      catchUp();
    });
  }
  async function confirmReview(review) {
    const update = (change) =>
      setUploads((jobs) => jobs.map((job) => (job.id === review.key ? { ...job, ...change } : job)));
    M(null);
    update({ saving: true, review });
    try {
      const { id } = await signedApi("confirm", {
        key: review.key,
        extra: review.extra || [],
        values: review.vals.map((v) => (v === "?" ? null : Number(v))),
      }, 60000);
      update({ saving: false, saved: { id, call: review.call } });
      refresh();
    } catch (error) {
      update({ saving: false, failure: "Not saved. " + error.message });
      refresh(); // The save may have worked even though its reply was lost.
    }
  }
  effect(() => {
    if (!base) return;
    try {
      sessionStorage.setItem(workspaceKey(user), JSON.stringify({ build: import.meta.url, people: base }));
    } catch {
      sessionStorage.removeItem(workspaceKey(user)); // Too large to keep. The next load comes from the server.
    }
  }, [base]);
  const unsaved = pending.length > 0 || uploads.some((job) => job.saving);
  effect(() => {
    if (!unsaved) return;
    const warn = (event) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);
  async function signOut() {
    setSignOutError("");
    await saves.last;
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
  const toggle = (t) =>
    save("done", { call: t.call, id: t.id, done: t.status !== "Done" });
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
                    "Manage workspace appearance and extraction preferences.",
                  ][page]
                }
              </p>
            </div>
            <div className="row tools">
              {pending.length > 0 && <small role="status">Saving…</small>}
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
              loaded={(id) => calls.some((row) => row.call.call_id === id)}
              ready={(result) => {
                if (result.key) {
                  M((current) => current ?? { review: result });
                } else {
                  refresh();
                }
              }}
              open={(result) => {
                if (result.key) return M({ review: result });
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
                    1,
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
          {page === 3 && (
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
          key={modal.draft ? "draft" : "brief"}
          initial={modal.call}
          draft={modal.draft}
          close={() => M(null)}
          refresh={refresh}
          save={save}
          saved={() => saves.last}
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
          confirm={confirmReview}
        />
      )}
      {failures.length > 0 && (
        <SaveFailures
          failures={failures}
          dismiss={(failure) => setFailures((all) => all.filter((x) => x !== failure))}
          retry={({ path, body }) => save(path, body)}
          edit={({ body, person }) =>
            M({ id: person.id, call: body.call, draft: { call: body.call, id: body.signal_id, draft: body.signal } })
          }
        />
      )}
    </div>
  );
}
function SaveFailures({ failures, dismiss, retry, edit }) {
  const node = useRef();
  const [target, setTarget] = state(document.body);
  // An open dialog blocks clicks outside it, so the message lives inside the dialog while there is one.
  effect(() => {
    setTarget([...document.querySelectorAll("dialog[open]")].at(-1) || document.body);
  });
  effect(() => {
    node.current.hidePopover?.();
    node.current.showPopover?.();
  }, [failures, target]);
  return createPortal(
    <div className="save-failures" popover="manual" ref={node}>
      {failures.map((failure, i) => {
        const { action } = failure.body;
        const verb = action?.startsWith("delete_") ? "delete" : "save";
        return (
          <div className="card row" role="alert" key={i}>
            <div>
              <strong>
                Couldn’t {verb} {action?.endsWith("_investor") ? failure.person?.name : `the change for ${failure.person?.name}`}
              </strong>
              <small>
                {failure.error.status ? failure.error.message.replace(/\.?$/, ".") : "The connection was lost."} It has been put back.
              </small>
            </div>
            <button
              className="outline"
              onClick={() => {
                dismiss(failure);
                (action === "edit_signal" ? edit : retry)(failure);
              }}
            >
              {action === "edit_signal" ? "Edit again" : "Retry"}
            </button>
            <button aria-label="Dismiss" onClick={() => dismiss(failure)}><X /></button>
          </div>
        );
      })}
    </div>,
    target,
  );
}
const root = createRoot(document.querySelector("#root"));
function start(c) {
  cfg = c;
  if (!c.url) return root.render(<Workspace />);
  client = createClient(c.url, c.key);
  client.auth.onAuthStateChange((_, s) => {
    token = s?.access_token;
    if (!s) forgetWorkspace();
    root.render(
      s?.user.app_metadata.username ? (
        <Workspace key={s.user.id} user={s.user} />
      ) : (
        <Auth />
      ),
    );
  });
}
// These settings are public and rarely change, so start from the last copy while a sleeping server wakes up.
const known = localStorage.config;
if (known) start(JSON.parse(known));
api("config")
  .then(({ models: { deepseek, qwen, gemini }, ...rest }) => {
    const c = { ...rest, models: { deepseek, qwen, gemini } };
    const latest = JSON.stringify(c);
    localStorage.config = latest;
    if (!known) start(c);
    else if (known !== latest) {
      const old = JSON.parse(known);
      if (old.url !== c.url || old.key !== c.key) location.reload();
      else cfg = c;
    }
  })
  .catch((e) => known || root.render(<p>{e.message}</p>));
