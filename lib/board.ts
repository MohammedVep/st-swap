import "server-only";
import { createClient } from "@supabase/supabase-js";
import { dayLabel, partnersFrom, RULESET, Store, type Assignment, type Check, type Finding, type Status, type SwapRequest } from "./rules";

export type Source = "export" | "late" | "form";
type RequestRow = SwapRequest & {
  posted_at: string; requesting_partner_name: string; chat_message: string; supervisor_reaction: string;
  source: Source; shift_date: string; shift_start: string; shift_end: string; shift_role: string; station: string;
};
type Fix = { request_id: string; covering_partner_id: string | null; return_shift_id: string | null };
type Decision = Fix & { decision: "approved" | "blocked"; check_status: Status; findings: Finding[]; decided_at: string };

export type Leg = { shiftId: string; date: string; start: string; end: string; role: string; station: string };
export type Card = {
  id: string; source: Source; type: string; from: string; to: string | null; leg: Leg; back: Leg | null;
  message: string; thumbsUp: boolean; status: Status; findings: Finding[]; fixed: boolean;
  options: { kind: "cover" | "return"; items: { id: string; label: string }[] } | null;
  decision: "approved" | "blocked" | null; decidedAt: string | null;
};
export type BoardView = { cards: Card[] };
export type FormData = { partners: { id: string; name: string }[]; shifts: { id: string; partnerId: string; label: string }[] };
export type Draft = { from: string; shift: string; type: string; to: string; back: string; note: string };
type StoredCheck = { request_id: string; status: Status; findings: Finding[]; board_version: number; ruleset: number };

export const db = () =>
  createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
    auth: { persistSession: false },
    global: { fetch: (url, init) => fetch(url, { ...init, cache: "no-store" }) },
  });

function must<T>({ data, error }: { data: T | null; error: { message: string } | null }): T {
  if (error) throw new Error(error.message);
  return data as T;
}

export async function loadBoard() {
  const client = db();
  // Version first: if anything changes while the rest loads, a later write is refused as stale.
  const { version } = must(await client.from("board_state").select("version").single()) as { version: number };
  const [schedule, requests, fixes, decisions, checks] = await Promise.all([
    client.from("posted_schedule").select("*").order("shift_id"),
    client.from("swap_requests").select("*").order("posted_at"),
    client.from("swap_fixes").select("*"),
    client.from("swap_decisions").select("*").order("decided_at"),
    client.from("swap_checks").select("request_id, status, findings, board_version, ruleset"),
  ]);
  const rows = must(schedule);
  const board = new Board(version, new Store(rows, partnersFrom(rows)), must(requests) as RequestRow[],
    must(fixes) as Fix[], must(decisions) as Decision[]);
  await board.useStored(must(checks) as StoredCheck[], async (fresh) => {
    const { error } = await client.from("swap_checks").upsert(fresh);
    if (error) console.error("swap_checks not saved", error.message); // results are still right; the next load retries
  });
  return board;
}

export class Board {
  readonly current: Assignment;
  private fixes: Map<string, Fix>;
  private decisions: Map<string, Decision>;
  private results = new Map<string, Check>();

  constructor(readonly version: number, private store: Store, private rows: RequestRow[], fixes: Fix[], decisions: Decision[]) {
    this.fixes = new Map(fixes.map((f) => [f.request_id, f]));
    this.decisions = new Map(decisions.map((d) => [d.request_id, d]));
    this.current = store.posted();
    for (const d of decisions)
      if (d.decision === "approved") this.current = store.apply(this.request(d.request_id)!, this.current);
  }

  /** Use the results stored in Supabase, or work them out and store them if the board has changed since. */
  async useStored(stored: StoredCheck[], save: (rows: object[]) => Promise<void>) {
    const good = new Map(stored.filter((c) => c.board_version === this.version && c.ruleset === RULESET).map((c) => [c.request_id, c]));
    if (this.rows.every((r) => good.has(r.request_id))) {
      this.results = good;
      return;
    }
    this.results = new Map(this.rows.map(({ request_id: id }) => {
      const d = this.decisions.get(id);
      return [id, d ? { status: d.decision, findings: d.findings } : this.check(this.request(id)!)];
    }));
    await save([...this.results].map(([request_id, { status, findings }]) => ({
      request_id, status, findings, rule_ids: [...new Set(findings.map((f) => f.rule))],
      reason: findings.map((f) => f.text).join(" "), board_version: this.version, ruleset: RULESET, checked_at: new Date().toISOString(),
    })));
  }

  /** Partner and shift choices for the new swap form, on the schedule as it stands now. */
  formData(): FormData {
    return {
      partners: [...this.store.partners.values()].map((p) => ({ id: p.partner_id, name: p.name })).sort((a, b) => a.name.localeCompare(b.name)),
      shifts: [...this.store.shifts.values()].map((s) => ({
        id: s.shift_id, partnerId: this.current.get(s.shift_id)!,
        label: `${dayLabel(s.shift_date)}, ${s.shift_start.slice(0, 5)}-${s.shift_end.slice(0, 5)}, ${s.station}${s.shift_role === "shift_supervisor" ? " supervisor" : ""} (${s.shift_id})`,
      })),
    };
  }

  draft(d: Draft): SwapRequest & { requesting_partner_name: string } {
    const name = (id: string) => this.store.partners.get(id)?.name;
    return {
      request_id: "NEW", swap_type: d.type, shift_id: d.shift, requesting_partner_id: d.from, requesting_partner_name: name(d.from) ?? d.from,
      covering_partner_id: d.to || null, covering_partner_name: d.to ? name(d.to) ?? d.to : null,
      return_shift_id: d.type === "trade" && d.back ? d.back : null,
    };
  }

  isRemovable = (id: string) => !this.decisions.has(id) && this.rows.some((r) => r.request_id === id && r.source === "form");
  isDecided = (id: string) => this.decisions.has(id);

  /** The request with any manager fix, or the details it was decided on, filled in. */
  request(id: string): RequestRow | undefined {
    const row = this.rows.find((r) => r.request_id === id);
    if (!row) return undefined;
    const fix = this.decisions.get(id) ?? this.fixes.get(id);
    const cover = fix?.covering_partner_id ?? row.covering_partner_id;
    return {
      ...row, covering_partner_id: cover, return_shift_id: fix?.return_shift_id ?? row.return_shift_id,
      covering_partner_name: this.store.partners.get(cover ?? "")?.name ?? row.covering_partner_name,
    };
  }

  check = (req: SwapRequest) => this.store.check(req, this.current);

  /** Taking a swap off the schedule must not break the ones put on after it. */
  reopenConflict(id: string): string | null {
    let a = this.store.posted();
    for (const d of this.decisions.values()) {
      if (d.decision !== "approved" || d.request_id === id) continue;
      const req = this.request(d.request_id)!;
      if (this.store.check(req, a).status === "blocked") return d.request_id;
      a = this.store.apply(req, a);
    }
    return null;
  }

  /** Choices that would let a pending request go ahead. */
  options(req: RequestRow): Card["options"] {
    const works = (r: SwapRequest) => this.check(r).status;
    const tag = (s: Status) => (s === "pending" ? ", over 40 h" : "");
    if (!req.covering_partner_id && req.swap_type === "giveaway") {
      const items = [...this.store.partners.values()].flatMap((p) => {
        const s = works({ ...req, covering_partner_id: p.partner_id, covering_partner_name: p.name });
        return s === "blocked" ? [] : [{ id: p.partner_id, label: p.name + tag(s) }];
      });
      return { kind: "cover", items: items.sort((a, b) => a.label.localeCompare(b.label)) };
    }
    if (req.covering_partner_id && req.swap_type === "trade" && !this.store.shifts.has(req.return_shift_id ?? "")) {
      const items = this.store.shiftsOf(req.covering_partner_id, this.current).flatMap((shift) => {
        const s = works({ ...req, return_shift_id: shift.shift_id });
        return s === "blocked" ? [] : [{ id: shift.shift_id,
          label: `${shift.shift_date.slice(5)} ${shift.shift_start.slice(0, 5)}-${shift.shift_end.slice(0, 5)} ${shift.station} (${shift.shift_id})${tag(s)}` }];
      });
      return { kind: "return", items };
    }
    return null;
  }

  view(): BoardView {
    const leg = (s: { shift_id: string; shift_date: string; shift_start: string; shift_end: string; shift_role: string; station: string }): Leg => ({
      shiftId: s.shift_id, date: s.shift_date, start: s.shift_start.slice(0, 5), end: s.shift_end.slice(0, 5),
      role: s.shift_role === "shift_supervisor" ? "Supervisor" : "Barista", station: s.station,
    });
    return {
      cards: this.rows.map(({ request_id: id }) => {
        const req = this.request(id)!;
        const d = this.decisions.get(id);
        const { status, findings } = this.results.get(id)!;
        const back = this.store.shifts.get(req.return_shift_id ?? "");
        return {
          id, source: req.source, type: req.swap_type, from: req.requesting_partner_name, to: req.covering_partner_name,
          leg: leg(req), back: back ? leg(back) : null, message: req.chat_message, thumbsUp: req.supervisor_reaction === "thumbs_up",
          status, findings, fixed: !d && this.fixes.has(id), options: d ? null : this.options(req),
          decision: d?.decision ?? null, decidedAt: d?.decided_at ?? null,
        };
      }),
    };
  }
}
