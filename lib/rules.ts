// The board's rules: R1-R6 from the late requests file, plus the README rules that don't
// conflict with them. Where the two disagree, the late file wins (see README).
// swap_checker.py applies the same rules; tests/board checks that they agree.

export type Shift = {
  shift_id: string; shift_date: string; shift_start: string; shift_end: string; shift_hours: number;
  shift_type: string; shift_role: string; station: string; partner_id: string;
};
export type Partner = {
  partner_id: string; name: string; is_minor: boolean; bar_trained: boolean;
  register_trained: boolean; key_holder: boolean; supervisor_trained: boolean;
};
export type SwapRequest = {
  request_id: string; requesting_partner_id: string; covering_partner_id: string | null;
  covering_partner_name: string | null; swap_type: string; shift_id: string; return_shift_id: string | null;
};
export type Status = "approved" | "pending" | "blocked";
export type RuleId = "R1" | "R2" | "R3" | "R4" | "R5" | "R6" | "Weekday" | "One a day" | "Valid" | "Info" | "Manager";
export type Finding = { rule: RuleId; text: string };
export type Check = { status: Status; findings: Finding[] };
/** shift_id -> partner_id */
export type Assignment = Map<string, string>;

/** Raise this when a rule changes, so stored results are worked out again. */
export const RULESET = 1;
export const MIN_REST_HOURS = 10;
export const WEEKLY_CAP = 40;
export const MINOR_EARLIEST = "06:00";

const HOUR = 3_600_000;
const start = (s: Shift) => Date.parse(`${s.shift_date}T${s.shift_start.slice(0, 5)}Z`);
const end = (s: Shift) => {
  const e = Date.parse(`${s.shift_date}T${s.shift_end.slice(0, 5)}Z`);
  return e <= start(s) ? e + 24 * HOUR : e;
};
const weekday = (s: Shift) => (new Date(start(s)).getUTCDay() + 6) % 7; // Monday = 0
export const weekOf = (s: Shift) =>
  new Date(Date.parse(s.shift_date) - weekday(s) * 24 * HOUR).toISOString().slice(0, 10);
export const dayLabel = (date: string) =>
  new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" })
    .format(new Date(date)).replace(",", "");
const label = (s: Shift) => `${dayLabel(s.shift_date)} ${s.shift_start.slice(0, 5)}-${s.shift_end.slice(0, 5)} (${s.shift_id})`;

export class Store {
  readonly shifts: Map<string, Shift>;
  constructor(shifts: Shift[], readonly partners: Map<string, Partner>) {
    this.shifts = new Map(shifts.map((s) => [s.shift_id, s]));
  }

  posted(): Assignment {
    return new Map([...this.shifts.values()].map((s) => [s.shift_id, s.partner_id]));
  }

  /** The schedule once a swap goes ahead. */
  apply(req: SwapRequest, base: Assignment): Assignment {
    const after = new Map(base);
    after.set(req.shift_id, req.covering_partner_id!);
    if (req.swap_type === "trade") after.set(req.return_shift_id!, req.requesting_partner_id);
    return after;
  }

  shiftsOf(partnerId: string, a: Assignment): Shift[] {
    return [...a].filter(([, p]) => p === partnerId).map(([id]) => this.shifts.get(id)!);
  }

  check(req: SwapRequest, base: Assignment): Check {
    const info = this.missing(req);
    if (info.length) return { status: "pending", findings: info };
    const invalid = this.invalid(req, base);
    if (invalid.length) return { status: "blocked", findings: invalid };

    const findings: Finding[] = [];
    const add = (rule: RuleId, text: string) => {
      if (!findings.some((f) => f.text === text)) findings.push({ rule, text });
    };
    const requester = this.partners.get(req.requesting_partner_id)!;
    const cover = this.partners.get(req.covering_partner_id!)!;
    const takes: [Partner, Shift][] = [[cover, this.shifts.get(req.shift_id)!]];
    if (req.swap_type === "trade") takes.push([requester, this.shifts.get(req.return_shift_id!)!]);
    const after = this.apply(req, base);

    for (const [p, s] of takes) {
      for (const other of this.shiftsOf(p.partner_id, after)) {
        if (other.shift_id === s.shift_id) continue;
        const [first, second] = start(other) < start(s) ? [other, s] : [s, other];
        const gap = (start(second) - end(first)) / HOUR;
        // R1 always blocks, whatever else is true of the request.
        if (gap < 0) add("R1", `${p.name} would work two shifts at once: ${label(first)} and ${label(second)}.`);
        else if (gap < MIN_REST_HOURS)
          add("R1", `${p.name} would have only ${+gap.toFixed(2)} hours of rest between ${label(first)} and ${label(second)}. The minimum is ${MIN_REST_HOURS}.`);
        if (first.shift_date === second.shift_date)
          add("One a day", `${p.name} would work two shifts on ${dayLabel(s.shift_date)}.`);
      }
      if (s.shift_role === "shift_supervisor") {
        if (!p.supervisor_trained) add("R2", `${p.name} isn't supervisor trained, and ${s.shift_id} is a shift supervisor shift.`);
        if (!p.key_holder) add("R3", `${p.name} isn't a key holder, and ${s.shift_id} is a shift supervisor shift.`);
      }
      if (["opening", "closing"].includes(s.shift_type) && this.crewHasKeys(s, base) && !this.crewHasKeys(s, after))
        add("R3", `The ${dayLabel(s.shift_date)} ${s.shift_type} crew would have no key holder.`);
      if (!(s.station === "bar" ? p.bar_trained : p.register_trained))
        add("R4", `${p.name} isn't ${s.station} trained, and ${s.shift_id} is a ${s.station} shift.`);
      if (p.is_minor) {
        if (s.shift_start.slice(0, 5) < MINOR_EARLIEST)
          add("R5", `${p.name} can't start at ${s.shift_start.slice(0, 5)}. Minors start at ${MINOR_EARLIEST} or later.`);
        if (weekday(s) < 5 && !this.partners.get(base.get(s.shift_id)!)!.is_minor)
          add("Weekday", `${p.name} can't take an adult's weekday shift. Minors can on weekends.`);
      }
    }

    for (const p of [requester, cover])
      for (const week of new Set(takes.map(([, s]) => weekOf(s)))) {
        const mine = this.shiftsOf(p.partner_id, after).filter((s) => weekOf(s) === week);
        const total = mine.reduce((sum, s) => sum + Number(s.shift_hours), 0);
        if (total > WEEKLY_CAP)
          add("R6", `${p.name} would reach ${total} hours in the week of ${dayLabel(week)}. Over ${WEEKLY_CAP} needs the store manager.`);
      }

    const status = findings.some((f) => f.rule !== "R6") ? "blocked" : findings.length ? "pending" : "approved";
    return { status, findings };
  }

  private crewHasKeys(shift: Shift, a: Assignment) {
    return [...this.shifts.values()].some((s) =>
      s.shift_date === shift.shift_date && s.shift_type === shift.shift_type && this.partners.get(a.get(s.shift_id)!)?.key_holder);
  }

  private missing(req: SwapRequest): Finding[] {
    const out: Finding[] = [];
    if (!req.covering_partner_id || !req.covering_partner_name)
      out.push({ rule: "Info", text: "No covering partner is named yet." });
    if (req.swap_type === "trade" && !this.shifts.has(req.return_shift_id ?? ""))
      out.push({ rule: "Info", text: req.return_shift_id
        ? `Return shift ${req.return_shift_id} isn't on the schedule. It may be a typo.`
        : "This trade has no return shift." });
    return out;
  }

  private invalid(req: SwapRequest, base: Assignment): Finding[] {
    const out: Finding[] = [];
    const bad = (text: string) => out.push({ rule: "Valid", text });
    const name = (id: string) => this.partners.get(id)?.name ?? id;
    if (!this.partners.has(req.covering_partner_id!)) bad(`${req.covering_partner_name} (${req.covering_partner_id}) isn't on the schedule.`);
    if (!this.partners.has(req.requesting_partner_id)) bad(`${req.requesting_partner_id} isn't on the schedule.`);
    if (req.covering_partner_id === req.requesting_partner_id) bad("A partner can't cover their own shift.");
    if (!["giveaway", "trade"].includes(req.swap_type)) bad(`Unknown swap type "${req.swap_type}".`);
    if (!this.shifts.has(req.shift_id)) bad(`Shift ${req.shift_id} doesn't exist.`);
    else if (base.get(req.shift_id) !== req.requesting_partner_id) bad(`${name(req.requesting_partner_id)} isn't on ${req.shift_id}.`);
    if (req.swap_type === "trade" && base.get(req.return_shift_id!) !== req.covering_partner_id)
      bad(`${name(req.covering_partner_id!)} isn't on ${req.return_shift_id}.`);
    return out;
  }
}

/** Partners appear on the schedule rows; pull them out once each. */
export function partnersFrom(rows: (Omit<Partner, "name"> & { partner_name: string })[]): Map<string, Partner> {
  return new Map(rows.map((r) => [r.partner_id, {
    partner_id: r.partner_id, name: r.partner_name, is_minor: r.is_minor, bar_trained: r.bar_trained,
    register_trained: r.register_trained, key_holder: r.key_holder, supervisor_trained: r.supervisor_trained,
  }]));
}
