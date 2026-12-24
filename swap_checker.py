#!/usr/bin/env python3
"""Swap checker: decides whether each group chat swap request can go ahead.

Reads the posted schedule and the swap requests (the two CSV files in this
folder) and gives every request a decision: Approved, Blocked or Pending, with
the rule ID and reason behind each one. See README.md for the rules. The live
board (lib/rules.ts) applies the same rules; npm test checks that they agree.

Usage:
    python3 swap_checker.py                      # check all requests, write results/
    python3 swap_checker.py SR-004 SR-019        # check named requests only
    python3 swap_checker.py --shift SHF-0179 --cover P-104
                                                 # check giving one shift to a partner

Needs only the Python 3 standard library.
"""

from __future__ import annotations

import argparse
import csv
import sys
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from pathlib import Path

HERE = Path(__file__).resolve().parent
SCHEDULE_CSV = HERE / "Store Posted Schedule, 30 Nov - 13 Dec 2026.csv"
REQUESTS_CSV = HERE / "Store Group Chat Swap Requests, Week of 7-13 Dec 2026.csv"
LATE_CSV = HERE / "Late Swap Requests (Post-Export, 30 Nov 2026).csv"
RESULTS_DIR = HERE / "results"

MIN_REST = timedelta(hours=10)
WEEKLY_CAP = 40.0
MINOR_EARLIEST = "06:00"

# Rule IDs and names, in the order they are checked.
RULES = {
    "Info": "Missing or mistyped information",
    "Valid": "Partners and shifts are on the schedule",
    "R1": "10 hours of rest",
    "One a day": "One shift per partner per day",
    "R2": "Supervisor trained for supervisor shifts",
    "R3": "Key holder on supervisor, opening and closing shifts",
    "R4": "Trained for the station",
    "R5": "Minors start at 06:00 or later",
    "Weekday": "Minors can't take an adult's weekday shift",
    "R6": "Over 40 hours goes to the store manager",
}
DECISIONS = ("Approved", "Blocked", "Pending")


# --------------------------------------------------------------------------- data


def day_label(d: date) -> str:
    return f"{d:%a} {d.day} {d:%b}"


@dataclass(frozen=True)
class Shift:
    shift_id: str
    start: datetime
    end: datetime
    hours: float
    shift_type: str  # opening, mid, closing
    role: str  # barista, shift_supervisor
    station: str  # bar, register
    partner_id: str  # partner on the posted schedule

    @property
    def day(self) -> date:
        return self.start.date()

    @property
    def week(self) -> date:
        """Monday of the shift's week."""
        return self.day - timedelta(days=self.day.weekday())

    @property
    def is_weekend(self) -> bool:
        return self.day.weekday() >= 5

    def label(self) -> str:
        return f"{day_label(self.day)} {self.start:%H:%M}-{self.end:%H:%M} ({self.shift_id})"


@dataclass(frozen=True)
class Partner:
    partner_id: str
    name: str
    is_minor: bool
    bar_trained: bool
    register_trained: bool
    key_holder: bool
    supervisor_trained: bool


@dataclass(frozen=True)
class Request:
    request_id: str
    requesting_partner_id: str
    covering_partner_id: str  # "" when nobody is named
    swap_type: str  # giveaway or trade
    shift_id: str
    return_shift_id: str  # "" for a giveaway
    # "" when the request leaves it blank; None for --shift checks, which only take an ID
    covering_partner_name: str | None = None


@dataclass
class Result:
    request: Request
    decision: str = "Approved"
    failures: list[tuple[str, str]] = field(default_factory=list)

    @property
    def rules_failed(self) -> str:
        return ", ".join(dict.fromkeys(rule for rule, _ in self.failures)) or "-"

    @property
    def reason(self) -> str:
        return " ".join(msg for _, msg in self.failures)


def _bool(value: str) -> bool:
    return value.strip().lower() == "true"


def load_schedule(path: Path = SCHEDULE_CSV) -> tuple[dict[str, Shift], dict[str, Partner]]:
    shifts: dict[str, Shift] = {}
    partners: dict[str, Partner] = {}
    with open(path, newline="", encoding="utf-8-sig") as f:
        for row in csv.DictReader(f):
            start = datetime.fromisoformat(f"{row['shift_date']}T{row['shift_start']}")
            end = datetime.fromisoformat(f"{row['shift_date']}T{row['shift_end']}")
            if end <= start:  # a shift that runs past midnight
                end += timedelta(days=1)
            shifts[row["shift_id"]] = Shift(
                shift_id=row["shift_id"],
                start=start,
                end=end,
                hours=float(row["shift_hours"]),
                shift_type=row["shift_type"],
                role=row["shift_role"],
                station=row["station"],
                partner_id=row["partner_id"],
            )
            partners.setdefault(
                row["partner_id"],
                Partner(
                    partner_id=row["partner_id"],
                    name=row["partner_name"],
                    is_minor=_bool(row["is_minor"]),
                    bar_trained=_bool(row["bar_trained"]),
                    register_trained=_bool(row["register_trained"]),
                    key_holder=_bool(row["key_holder"]),
                    supervisor_trained=_bool(row["supervisor_trained"]),
                ),
            )
    return shifts, partners


def load_requests(path: Path = REQUESTS_CSV) -> list[Request]:
    with open(path, newline="", encoding="utf-8-sig") as f:
        return [
            Request(
                request_id=row.get("request_id") or row["case_id"],
                requesting_partner_id=row["requesting_partner_id"].strip(),
                covering_partner_id=row["covering_partner_id"].strip(),
                swap_type=row["swap_type"].strip(),
                shift_id=row["shift_id"].strip(),
                return_shift_id=row["return_shift_id"].strip(),
                covering_partner_name=row["covering_partner_name"].strip(),
            )
            for row in csv.DictReader(f)
        ]


# --------------------------------------------------------------------------- checker


class SwapChecker:
    def __init__(self, shifts: dict[str, Shift], partners: dict[str, Partner]):
        self.shifts = shifts
        self.partners = partners
        self.posted = {sid: s.partner_id for sid, s in shifts.items()}

    # ---- helpers

    def _shifts_of(self, partner_id: str, assignment: dict[str, str]) -> list[Shift]:
        return sorted(
            (self.shifts[sid] for sid, pid in assignment.items() if pid == partner_id),
            key=lambda s: s.start,
        )

    def _week_hours(self, partner_id: str, week: date, assignment: dict[str, str]) -> float:
        return sum(s.hours for s in self._shifts_of(partner_id, assignment) if s.week == week)

    def _crew_has_key_holder(self, shift: Shift, assignment: dict[str, str]) -> bool:
        return any(
            self.partners[assignment[s.shift_id]].key_holder
            for s in self.shifts.values()
            if s.day == shift.day and s.shift_type == shift.shift_type
        )

    # ---- the check

    def check(self, req: Request) -> Result:
        result = Result(req)

        def fail(rule: str, msg: str) -> None:
            if (rule, msg) not in result.failures:
                result.failures.append((rule, msg))

        # Pending: the request can't be decided until someone fixes its information.
        # Checked first and reported alone.
        for msg in self._missing_info(req):
            fail("Info", msg)
        if result.failures:
            result.decision = "Pending"
            return result

        # The other rules need real partners and shifts, so this is reported alone too.
        for msg in self._validate(req):
            fail("Valid", msg)
        if result.failures:
            result.decision = "Blocked"
            return result

        requester = self.partners[req.requesting_partner_id]
        cover = self.partners[req.covering_partner_id]
        shift = self.shifts[req.shift_id]

        # Who takes which shift, and the schedule after the swap.
        takes: list[tuple[Partner, Shift]] = [(cover, shift)]
        after = dict(self.posted)
        after[shift.shift_id] = cover.partner_id
        if req.swap_type == "trade":
            ret = self.shifts[req.return_shift_id]
            takes.append((requester, ret))
            after[ret.shift_id] = requester.partner_id

        for p, s in takes:
            # R1 and one shift a day, against the partner's other shifts.
            for other in self._shifts_of(p.partner_id, after):
                if other.shift_id == s.shift_id:
                    continue
                first, second = (other, s) if other.start < s.start else (s, other)
                gap = second.start - first.end
                if gap < timedelta(0):
                    fail("R1", f"{p.name} would work two shifts at once: {first.label()} and {second.label()}.")
                elif gap < MIN_REST:
                    fail("R1", f"{p.name} would have only {gap.total_seconds() / 3600:g} hours of rest between "
                               f"{first.label()} and {second.label()}. The minimum is 10.")
                if first.day == second.day:
                    fail("One a day", f"{p.name} would work two shifts on {day_label(s.day)}.")

            # R2 and R3: supervisor shifts.
            if s.role == "shift_supervisor":
                if not p.supervisor_trained:
                    fail("R2", f"{p.name} isn't supervisor trained, and {s.shift_id} is a shift supervisor shift.")
                if not p.key_holder:
                    fail("R3", f"{p.name} isn't a key holder, and {s.shift_id} is a shift supervisor shift.")

            # R3: opening and closing crews keep a key holder.
            if s.shift_type in ("opening", "closing"):
                if self._crew_has_key_holder(s, self.posted) and not self._crew_has_key_holder(s, after):
                    fail("R3", f"The {day_label(s.day)} {s.shift_type} crew would have no key holder.")

            # R4: trained for the station.
            if not (p.bar_trained if s.station == "bar" else p.register_trained):
                fail("R4", f"{p.name} isn't {s.station} trained, and {s.shift_id} is a {s.station} shift.")

            # R5 and weekdays: minors.
            if p.is_minor:
                if f"{s.start:%H:%M}" < MINOR_EARLIEST:
                    fail("R5", f"{p.name} can't start at {s.start:%H:%M}. Minors start at {MINOR_EARLIEST} or later.")
                if not s.is_weekend and not self.partners[self.posted[s.shift_id]].is_minor:
                    fail("Weekday", f"{p.name} can't take an adult's weekday shift. Minors can on weekends.")

        # R6: weekly hours, for both partners.
        for p in (requester, cover):
            for week in dict.fromkeys(s.week for _, s in takes):
                total = self._week_hours(p.partner_id, week, after)
                if total > WEEKLY_CAP:
                    fail("R6", f"{p.name} would reach {total:g} hours in the week of {day_label(week)}. "
                               "Over 40 needs the store manager.")

        # R6 alone goes to the manager. Any other broken rule blocks the swap.
        if any(rule != "R6" for rule, _ in result.failures):
            result.decision = "Blocked"
        elif result.failures:
            result.decision = "Pending"
        return result

    def _missing_info(self, req: Request) -> list[str]:
        unclear = []
        if not req.covering_partner_id or req.covering_partner_name == "":
            unclear.append("No covering partner is named yet.")
        if req.swap_type == "trade":
            if not req.return_shift_id:
                unclear.append("This trade has no return shift.")
            elif req.return_shift_id not in self.shifts:
                unclear.append(f"Return shift {req.return_shift_id} isn't on the schedule. It may be a typo.")
        return unclear

    def _validate(self, req: Request) -> list[str]:
        problems = []

        def name(pid: str) -> str:
            return self.partners[pid].name if pid in self.partners else pid

        if req.covering_partner_id not in self.partners:
            problems.append(f"{req.covering_partner_name or req.covering_partner_id} ({req.covering_partner_id}) "
                            "isn't on the schedule.")
        if req.requesting_partner_id not in self.partners:
            problems.append(f"{req.requesting_partner_id} isn't on the schedule.")
        if req.covering_partner_id == req.requesting_partner_id:
            problems.append("A partner can't cover their own shift.")
        if req.swap_type not in ("giveaway", "trade"):
            problems.append(f'Unknown swap type "{req.swap_type}".')
        if req.shift_id not in self.shifts:
            problems.append(f"Shift {req.shift_id} doesn't exist.")
        elif self.posted[req.shift_id] != req.requesting_partner_id:
            problems.append(f"{name(req.requesting_partner_id)} isn't on {req.shift_id}.")
        if req.swap_type == "trade" and self.posted[req.return_shift_id] != req.covering_partner_id:
            problems.append(f"{name(req.covering_partner_id)} isn't on {req.return_shift_id}.")
        return problems


# --------------------------------------------------------------------------- output


def write_results(results: list[Result], out_dir: Path = RESULTS_DIR) -> None:
    out_dir.mkdir(exist_ok=True)
    with open(out_dir / "swap_results.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["request_id", "swap_type", "shift_id", "return_shift_id", "requesting_partner_id",
                    "covering_partner_id", "decision", "rules_failed", "reason"])
        for r in results:
            q = r.request
            w.writerow([q.request_id, q.swap_type, q.shift_id, q.return_shift_id, q.requesting_partner_id,
                        q.covering_partner_id, r.decision, r.rules_failed, r.reason])

    counts = {d: sum(r.decision == d for r in results) for d in DECISIONS}
    lines = [
        "# Swap check results",
        "",
        "Generated by `swap_checker.py` from the posted schedule and the group chat swap requests.",
        "",
        f"**{counts['Approved']} Approved, {counts['Blocked']} Blocked, {counts['Pending']} Pending** "
        f"out of {len(results)} requests.",
        "",
        "| Request | Shift | Decision | Rules failed | Reason |",
        "|---------|-------|----------|--------------|--------|",
    ]
    for r in results:
        q = r.request
        shift = q.shift_id + (f" ↔ {q.return_shift_id}" if q.return_shift_id else "")
        lines.append(f"| {q.request_id} | {shift} | {r.decision} | {r.rules_failed} | {r.reason.replace('|', '/')} |")
    (out_dir / "swap_results.md").write_text("\n".join(lines) + "\n", encoding="utf-8")


def print_result(r: Result) -> None:
    q = r.request
    shift = q.shift_id + (f" <-> {q.return_shift_id}" if q.return_shift_id else "")
    print(f"{q.request_id}  {q.swap_type:8}  {shift:22}  {r.decision}")
    for rule, msg in r.failures:
        print(f"    {'?' if rule == 'Info' else 'x'} {rule} ({RULES[rule]}): {msg}")


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Check shift swap requests against the store rules.")
    ap.add_argument("requests", nargs="*", help="request IDs to check (default: all)")
    ap.add_argument("--shift", help="check giving this shift away, instead of a chat request")
    ap.add_argument("--cover", help="partner who would take --shift")
    ap.add_argument("--no-write", action="store_true", help="don't write results/ files")
    args = ap.parse_args(argv)

    shifts, partners = load_schedule()
    checker = SwapChecker(shifts, partners)

    if args.shift or args.cover:
        if not (args.shift and args.cover):
            ap.error("--shift and --cover go together")
        owner = shifts[args.shift].partner_id if args.shift in shifts else ""
        req = Request("CHECK", owner, args.cover, "giveaway", args.shift, "")
        r = checker.check(req)
        print_result(r)
        return 0 if r.decision == "Approved" else 1

    all_requests = load_requests()
    wanted = set(args.requests)
    unknown = wanted - {q.request_id for q in all_requests}
    if unknown:
        ap.error(f"unknown request IDs: {', '.join(sorted(unknown))}")
    results = [checker.check(q) for q in all_requests if not wanted or q.request_id in wanted]
    for r in results:
        print_result(r)

    counts = {d: sum(r.decision == d for r in results) for d in DECISIONS}
    print(f"\n{counts['Approved']} Approved, {counts['Blocked']} Blocked, {counts['Pending']} Pending")
    if not wanted and not args.no_write:
        write_results(results)
        print(f"Results written to {RESULTS_DIR.relative_to(HERE)}/swap_results.csv and swap_results.md")
    return 0


if __name__ == "__main__":
    sys.exit(main())
