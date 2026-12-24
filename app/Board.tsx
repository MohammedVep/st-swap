"use client";
import { createClient } from "@supabase/supabase-js";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import type { BoardView, Card, FormData as FormChoices, Leg, Source } from "@/lib/board";
import { dayLabel, type Status } from "@/lib/rules";
import { clearFix, decide, fix, lock, removeSwap, reopen, unlock } from "./actions";
import NewSwap from "./NewSwap";

const LANES: { status: Status; title: string; hint: string; empty: string }[] = [
  { status: "approved", title: "Approved", hint: "Passes every rule. Put it on the schedule to move the shift.", empty: "Nothing waiting to go on the schedule." },
  { status: "pending", title: "Pending", hint: "Needs a manager or missing details.", empty: "Nothing needs a manager." },
  { status: "blocked", title: "Blocked", hint: "Breaks a rule, so the shift can't move.", empty: "Nothing is blocked." },
];
const WORD: Record<Status, string> = { approved: "Approved", pending: "Pending", blocked: "Blocked" };
const SOURCES: [Source | "all", string][] = [["export", "Original requests"], ["late", "Late requests"], ["form", "New swaps"], ["all", "All"]];
const VIEWS = [["list", "Decisions"], ["board", "Approval board"], ["new", "New swap"]] as const;
const RULES = [
  ["R1", "10 hours of rest between shifts"], ["R2", "Supervisor shifts need a supervisor-trained partner"],
  ["R3", "Supervisor shifts, openings and closings need a key holder"], ["R4", "Trained for the station, bar or register"],
  ["R5", "Minors start at 06:00 or later"], ["R6", "Over 40 hours a week goes to the store manager"],
  ["Weekday", "Minors can't take an adult's weekday shift"], ["One a day", "One shift per partner per day"],
  ["Valid", "The partners and shifts are on the schedule"],
];

function useLive() {
  const router = useRouter();
  const [live, setLive] = useState(false);
  useEffect(() => {
    const client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!);
    const channel = client.channel("board")
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "board_state" }, () => router.refresh())
      .subscribe((s) => { setLive(s === "SUBSCRIBED"); if (s === "SUBSCRIBED") router.refresh(); });
    const wake = () => document.visibilityState === "visible" && router.refresh();
    document.addEventListener("visibilitychange", wake);
    const timer = setInterval(wake, 60_000); // in case the live connection drops
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", wake); void client.removeChannel(channel); };
  }, [router]);
  return live;
}

export default function Board({ cards, manager, form }: BoardView & { manager: boolean; form: FormChoices | null }) {
  const live = useLive();
  const [query, setQuery] = useState("");
  const [view, setView] = useState<(typeof VIEWS)[number][0]>("list");
  const [source, setSource] = useState<Source | "all">("export");
  const q = query.trim().toLowerCase();
  const shown = cards.filter((c) => (source === "all" || c.source === source) &&
    (!q || [c.id, c.from, c.to, c.leg.shiftId, c.back?.shiftId].some((t) => t?.toLowerCase().includes(q))));
  const open = shown.filter((c) => !c.decision);
  const done = shown.filter((c) => c.decision).sort((a, b) => b.decidedAt!.localeCompare(a.decidedAt!));

  return (
    <>
      <header className="top">
        <div>
          <h1>Shift Swap Board</h1>
          <p className="live" data-on={live} role="status">{live ? "Live" : "Connecting"} · week of 7-13 Dec 2026</p>
        </div>
        <Manager manager={manager} />
      </header>
      <div className="views" role="group" aria-label="View">
        {VIEWS.map(([id, text]) => <button key={id} aria-pressed={view === id} onClick={() => setView(id)}>{text}</button>)}
      </div>
      {view !== "new" && <div className="tools">
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Partner, request or shift ID" aria-label="Search requests" />
        <label>Show <select value={source} onChange={(e) => setSource(e.target.value as Source | "all")}>
          {SOURCES.map(([id, text]) => <option key={id} value={id}>{text} ({cards.filter((c) => id === "all" || c.source === id).length})</option>)}</select></label>
        {view === "board" && <nav aria-label="Jump to">{LANES.map((l) => <a key={l.status} href={`#${l.status}`}>{l.title}</a>)}<a href="#decided">Decided</a></nav>}
      </div>}
      <main>
        {view === "list" && <DecisionList cards={shown} />}
        {view === "new" && (form ? <NewSwap form={form} onSaved={() => setSource("all")} />
          : <p className="empty">Enter the manager passcode at the top of the page to add a swap.</p>)}
        {view === "board" && <><div className="lanes">
          {LANES.map((lane) => {
            const list = open.filter((c) => c.status === lane.status);
            return (
              <section key={lane.status} id={lane.status} className={`lane ${lane.status}`} aria-label={lane.title}>
                <div className="lanehead"><h2>{lane.title} <span>{list.length}</span></h2><p>{lane.hint}</p></div>
                {list.map((c) => <Ticket key={c.id} card={c} manager={manager} />)}
                {!list.length && <p className="empty">{q ? "No matches here." : lane.empty}</p>}
              </section>
            );
          })}
        </div>
        <section id="decided" className="decided">
          <h2>Decided <span>{done.length}</span></h2>
          {done.length ? <ul>{done.map((c) => <Done key={c.id} card={c} manager={manager} />)}</ul>
            : <p className="empty">Swaps a manager put on the schedule or blocked are listed here.</p>}
        </section></>}
        <details className="rules">
          <summary>The rules this board checks</summary>
          <dl>{RULES.map(([id, text]) => <div key={id}><dt>{id}</dt><dd>{text}</dd></div>)}</dl>
          <p>Every open request is rechecked against the posted schedule plus the swaps already put on it.</p>
        </details>
      </main>
    </>
  );
}

function DecisionList({ cards }: { cards: Card[] }) {
  const [only, setOnly] = useState<Status | null>(null);
  const rows = cards.filter((c) => !only || c.status === only).sort((a, b) => a.id.localeCompare(b.id));
  return (
    <section aria-label="Decisions">
      <div className="counts">
        {(Object.keys(WORD) as Status[]).map((s) => (
          <button key={s} className={s} aria-pressed={only === s} onClick={() => setOnly(only === s ? null : s)}>
            <b>{cards.filter((c) => c.status === s).length}</b> {WORD[s]}</button>))}
        <p role="status">{rows.length === cards.length ? (cards.length === 1 ? "1 decision" : `${cards.length} decisions`) : `${rows.length} of ${cards.length} decisions`}</p>
      </div>
      {rows.length ? (
        <table>
          <thead><tr><th>Request</th><th>Shift</th><th>Swap</th><th>Status</th><th>Rule ID and reason</th></tr></thead>
          <tbody>{rows.map((c) => (
            <tr key={c.id} className={c.status}>
              <th scope="row">{c.id}</th>
              <td>{dayLabel(c.leg.date)}, {c.leg.start}-{c.leg.end}<small>{c.leg.shiftId}{c.back && ` for ${c.back.shiftId}`}</small></td>
              <td>{c.from} → {c.to ?? "nobody yet"}<small>{c.type === "trade" ? "Trade" : "Giveaway"}</small></td>
              <td><span className="status">{WORD[c.status]}</span>{c.decision === "approved" && <small>On the schedule</small>}</td>
              <td>{c.findings.length ? <Why findings={c.findings} /> : "Passes every rule."}</td>
            </tr>))}</tbody>
        </table>
      ) : <p className="empty">No requests match.</p>}
    </section>
  );
}

const Why = ({ findings }: { findings: Card["findings"] }) =>
  <ul className="why">{findings.map((f) => <li key={f.text}><b>{f.rule}</b><span>{f.text}</span></li>)}</ul>;

function useAction() {
  const [busy, startTransition] = useTransition();
  const [error, setError] = useState<string>();
  const run = (fn: () => Promise<{ error?: string }>) => startTransition(async () => {
    try { setError((await fn()).error); } catch { setError("That didn't save. Check your connection and try again."); }
  });
  return { busy, error, run };
}

function Manager({ manager }: { manager: boolean }) {
  const { busy, error, run } = useAction();
  if (manager) return <button className="quiet" onClick={() => void lock()}>Lock decisions</button>;
  return (
    <form className="unlock" action={(data) => run(() => unlock(String(data.get("passcode"))))}>
      <label htmlFor="passcode">Manager passcode</label>
      <div><input id="passcode" name="passcode" type="password" autoComplete="current-password" required /><button className="go" disabled={busy}>Unlock</button></div>
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  );
}

const hour = (t: string) => Number(t.slice(0, 2)) + Number(t.slice(3)) / 60;
function Slot({ leg, who }: { leg: Leg; who: string }) {
  const [a, b] = [hour(leg.start), hour(leg.end)];
  return (
    <div className="slot">
      <p className="when"><strong>{dayLabel(leg.date)}</strong> <strong>{leg.start}-{leg.end}</strong></p>
      <div className="day" aria-hidden><i style={{ left: `${((a - 4) / 18) * 100}%`, width: `${((b - a) / 18) * 100}%` }} /></div>
      <p className="who">{who}</p>
      <p className="meta">{leg.role}, {leg.station} · {leg.shiftId}</p>
    </div>
  );
}

function Ticket({ card: c, manager }: { card: Card; manager: boolean }) {
  const { busy, error, run } = useAction();
  const canConfirm = c.status !== "blocked" && !c.findings.some((f) => f.rule === "Info");
  return (
    <article className="ticket" aria-busy={busy}>
      <p className="id"><b>{c.id}</b> {c.type === "trade" ? "Trade" : "Giveaway"}{c.source !== "export" && <em>{c.source === "late" ? "Late" : "New"}</em>}</p>
      <Slot leg={c.leg} who={`${c.from} → ${c.to ?? "nobody yet"}`} />
      {c.back && <Slot leg={c.back} who={`${c.to} → ${c.from}`} />}
      {c.findings.length > 0 && <Why findings={c.findings} />}
      {(c.message || c.thumbsUp) && <blockquote>{c.message}{c.thumbsUp && <small>Supervisor gave a 👍 in chat</small>}</blockquote>}
      {manager && (
        <div className="act">
          {c.options && (c.options.items.length ? (
            <form action={(d) => run(() => fix(c.id, String(d.get("pick"))))}>
              <label>{c.options.kind === "cover" ? "Who can cover" : "Correct return shift"}
                <select name="pick" required defaultValue=""><option value="" disabled>Choose one</option>
                  {c.options.items.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</select></label>
              <button className="quiet" disabled={busy}>Save</button>
            </form>
          ) : <p className="meta">{c.options.kind === "cover" ? "No partner can cover this shift under the rules." : "None of their shifts would pass the rules."}</p>)}
          <div className="buttons">
            {canConfirm && <button className="go" disabled={busy} onClick={() => run(() => decide(c.id, "approved", c.status))}>{c.status === "pending" ? "Approve over 40 h" : "Put on schedule"}</button>}
            {c.status !== "blocked" && <button className="quiet" disabled={busy} onClick={() => run(() => decide(c.id, "blocked", c.status))}>Block</button>}
            {c.source === "form" && <button className="quiet" disabled={busy} onClick={() => run(() => removeSwap(c.id))}>Delete</button>}
            {c.fixed && <button className="quiet" disabled={busy} onClick={() => run(() => clearFix(c.id))}>Undo my change</button>}
          </div>
        </div>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </article>
  );
}

function Done({ card: c, manager }: { card: Card; manager: boolean }) {
  const { busy, error, run } = useAction();
  return (
    <li>
      <span className={`mark ${c.decision}`}>{WORD[c.decision!]}</span>
      <span><b>{c.id}</b> {c.from} → {c.to ?? "nobody"}, {dayLabel(c.leg.date)} {c.leg.start}-{c.leg.end}
        {c.back && <>, for {dayLabel(c.back.date)} {c.back.start}-{c.back.end}</>}</span>
      <time dateTime={c.decidedAt!} suppressHydrationWarning>{new Date(c.decidedAt!).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}</time>
      {manager && <button className="quiet" disabled={busy} onClick={() => run(() => reopen(c.id))}>Reopen</button>}
      {error && <p className="error" role="alert">{error}</p>}
    </li>
  );
}
