"use client";
import { useEffect, useState, useTransition } from "react";
import type { Draft, FormData as FormChoices } from "@/lib/board";
import type { Check, RuleId } from "@/lib/rules";
import { checkDraft, createSwap } from "./actions";

const CHECKS: [RuleId, string][] = [
  ["R1", "10 hours of rest between shifts"], ["R2", "Supervisor trained for a supervisor shift"],
  ["R3", "Key holder where one is needed"], ["R4", "Trained for the station"],
  ["R5", "Minors start at 06:00 or later"], ["R6", "40 hours a week or less"],
];
const WORD = { approved: "Approved", pending: "Pending", blocked: "Blocked" };
const EMPTY: Draft = { from: "", shift: "", type: "giveaway", to: "", back: "", note: "" };

export default function NewSwap({ form, onSaved }: { form: FormChoices; onSaved: () => void }) {
  const [draft, setDraft] = useState(EMPTY);
  const [result, setResult] = useState<{ key: string; check?: Check; error?: string }>();
  const [message, setMessage] = useState<{ saved?: string; error?: string }>({});
  const [saving, startSaving] = useTransition();
  const { from, shift, type, to, back } = draft;
  // A new form object means the board changed, so the check runs again.
  const key = JSON.stringify([from, shift, type, to, back]);
  const ready = !!(from && shift);

  useEffect(() => {
    if (!ready) return;
    let current = true;
    checkDraft({ from, shift, type, to, back, note: "" })
      .then((r) => current && setResult({ key, ...r }))
      .catch(() => current && setResult({ key, error: "The rules couldn't be checked. Check your connection and change a field to retry." }));
    return () => { current = false; };
  }, [ready, from, shift, type, to, back, key, form]);

  const set = (change: Partial<Draft>) => { setMessage({}); setDraft((d) => ({ ...d, ...change })); };
  const shiftsOf = (id: string) => form.shifts.filter((s) => s.partnerId === id).map((s) => <option key={s.id} value={s.id}>{s.label}</option>);
  const people = (skip: string) => form.partners.filter((p) => p.id !== skip).map((p) => <option key={p.id} value={p.id}>{p.name} ({p.id})</option>);
  const shown = ready && result?.key === key ? result : undefined;
  const check = shown?.check;

  const save = () => check && startSaving(async () => {
    try {
      const r = await createSwap(draft, check.status);
      if (r.error) return setMessage({ error: r.error });
      setMessage({ saved: `Saved as ${r.id}: ${WORD[check.status]}. It's in the decisions list and on the approval board.` });
      setDraft(EMPTY);
      onSaved();
    } catch { setMessage({ error: "That didn't save. Check your connection and try again." }); }
  });

  return (
    <section className="newswap" aria-label="New swap">
      <form onSubmit={(e) => { e.preventDefault(); save(); }}>
        <h2>New swap</h2>
        <label>Partner giving up a shift
          <select required value={from} onChange={(e) => set({ from: e.target.value, shift: "", ...(e.target.value === to && { to: "", back: "" }) })}>
            <option value="">Choose a partner</option>{people("")}</select></label>
        <label>Their shift
          <select required disabled={!from} value={shift} onChange={(e) => set({ shift: e.target.value })}>
            <option value="">Choose a shift</option>{shiftsOf(from)}</select></label>
        <fieldset><legend>Type</legend>
          {["giveaway", "trade"].map((t) => <label key={t}><input type="radio" name="type" checked={type === t} onChange={() => set({ type: t, back: "" })} />{t === "trade" ? "Trade" : "Giveaway"}</label>)}</fieldset>
        <label>Partner covering
          <select value={to} onChange={(e) => set({ to: e.target.value, back: "" })}>
            <option value="">Nobody yet</option>{people(from)}</select></label>
        {type === "trade" && <label>Shift they give in return
          <select disabled={!to} value={back} onChange={(e) => set({ back: e.target.value })}>
            <option value="">Choose a shift</option>{shiftsOf(to)}</select></label>}
        <label>Note (optional)
          <input value={draft.note} maxLength={500} onChange={(e) => set({ note: e.target.value })} /></label>
        <button className="go" disabled={!check || saving}>{check ? `Save as ${WORD[check.status]}` : "Save"}</button>
        {message.error && <p className="error" role="alert">{message.error}</p>}
        {message.saved && <p className="saved" role="status">{message.saved}</p>}
      </form>
      <div className={`verdict ${check?.status ?? ""}`} aria-live="polite">
        <h2>{check ? WORD[check.status] : ready && !shown ? "Checking" : "Rule check"}</h2>
        {shown?.error && <p className="error">{shown.error}</p>}
        {!ready && <p className="meta">Choose a partner and a shift to see the result.</p>}
        {check && <Rules check={check} />}
      </div>
    </section>
  );
}

function Rules({ check }: { check: Check }) {
  const skipped = check.findings.some((f) => f.rule === "Info" || f.rule === "Valid");
  const extra = [...new Set(check.findings.map((f) => f.rule))].filter((r) => !CHECKS.some(([id]) => id === r));
  const rows: [RuleId, string][] = [...extra.map((r): [RuleId, string] => [r, { Info: "Request details", Valid: "On the schedule", Weekday: "Minors on weekdays" }[r as string] ?? "One shift per partner per day"]), ...CHECKS];
  return (
    <ol>{rows.map(([id, title]) => {
      const found = check.findings.filter((f) => f.rule === id);
      const word = found.length ? (id === "R6" ? "Needs manager" : id === "Info" ? "Missing" : "Fails") : skipped ? "Not checked" : "Passes";
      return <li key={id} className={found.length ? "bad" : skipped ? "" : "ok"}><b>{id}</b><span>{title}</span><em>{word}</em>
        {found.map((f) => <p key={f.text}>{f.text}</p>)}</li>;
    })}</ol>
  );
}
