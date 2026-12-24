#!/usr/bin/env python3
"""Swap checker: decides whether each group chat swap request can go ahead.

Reads the posted schedule and the swap requests (the two CSV files in this
folder) and gives every request a decision: Approved, Denied or Pending, with
the rule and reason behind each one. See README.md for the rules.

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
RESULTS_DIR = HERE / "results"

MIN_REST = timedelta(hours=10)
WEEKLY_CAP = 40.0
PERMISSIONS = ("bar_trained", "register_trained", "key_holder", "supervisor_trained")
PERMISSION_TEXT = {
    "bar_trained": "bar trained",
    "register_trained": "register trained",
    "key_holder": "a key holder",
    "supervisor_trained": "supervisor trained",
}

# Rule names, in the order they are reported.
RULES = {
    "info": "Missing or mistyped information",
    "valid": "Valid request",
    1: "Same permissions",
    2: "Trained for the shift",
    3: "Minors on weekdays",
    4: "10-hour rest gap",
    5: "Key holder on opening and closing",
    6: "No double booking",
    "cap": "40-hour weekly cap",
}
DECISIONS = ("Approved", "Denied", "Pending")


# --------------------------------------------------------------------------- data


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
        return f"{self.shift_id} ({self.start:%a %d %b} {self.start:%H:%M}-{self.end:%H:%M} {self.shift_type})"


@dataclass(frozen=True)
class Partner:
    partner_id: str
    name: str
    is_minor: bool
    bar_trained: bool
    register_trained: bool
    key_holder: bool
    supervisor_trained: bool

    def permissions(self) -> dict[str, bool]:
        return {p: getattr(self, p) for p in PERMISSIONS}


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
    failures: list[tuple[object, str]] = field(default_factory=list)
    notes: list[str] = field(default_factory=list)

    @property
    def rules_failed(self) -> str:
        nums = []
        for rule, _ in self.failures:
            tag = {"info": "info", "valid": "valid", "cap": "40h"}.get(rule, str(rule))
            if tag not in nums:
                nums.append(tag)
        return ", ".join(nums) or "-"

    @property
    def reason(self) -> str:
        return "; ".join(msg for _, msg in self.failures) or "; ".join(self.notes)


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
                request_id=row["request_id"],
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


def _hours(delta: timedelta) -> str:
    h = delta.total_seconds() / 3600
    return f"{h:g} h"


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
        fail = result.failures.append

        # Pending: the request can't be decided until someone fixes its information.
        # Checked first and reported alone.
        unclear = self._missing_info(req)
        if unclear:
            for msg in unclear:
                fail(("info", msg))
            result.decision = "Pending"
            return result

        # Valid request: checked next and also reported alone.
        problems = self._validate(req)
        if problems:
            for msg in problems:
                fail(("valid", msg))
            result.decision = "Denied"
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

        # Rule 1: same permissions.
        rp, cp = requester.permissions(), cover.permissions()
        diffs = [p for p in PERMISSIONS if rp[p] != cp[p]]
        if diffs:
            parts = []
            for p in diffs:
                has, lacks = (requester, cover) if rp[p] else (cover, requester)
                parts.append(f"{has.partner_id} is {PERMISSION_TEXT[p]}, {lacks.partner_id} is not")
            fail((1, "; ".join(parts)))

        for taker, s in takes:
            # Rule 2: trained for the shift.
            missing = []
            if s.station == "bar" and not taker.bar_trained:
                missing.append("bar trained")
            if s.station == "register" and not taker.register_trained:
                missing.append("register trained")
            if s.role == "shift_supervisor":
                if not taker.key_holder:
                    missing.append("a key holder")
                if not taker.supervisor_trained:
                    missing.append("supervisor trained")
            if missing:
                need = f"{s.station} {'supervisor' if s.role == 'shift_supervisor' else 'barista'} shift"
                fail((2, f"{taker.partner_id} takes {s.shift_id}, a {need}, but is not {' or '.join(missing)}"))

            # Rule 3: a minor may not take an adult's shift on a weekday.
            owner = self.partners[self.posted[s.shift_id]]
            if taker.is_minor:
                if s.is_weekend:
                    result.notes.append(f"Minor {taker.partner_id} taking a weekend shift ({s.shift_id}) is allowed")
                elif not owner.is_minor:
                    fail((3, f"{taker.partner_id} is a minor taking adult {owner.partner_id}'s weekday shift {s.label()}"))

            # Rules 4 and 6: rest gap and double booking, against the taker's other shifts.
            for other in self._shifts_of(taker.partner_id, after):
                if other.shift_id == s.shift_id:
                    continue
                first, second = (other, s) if other.start < s.start else (s, other)
                gap = second.start - first.end
                if gap < MIN_REST:
                    if gap < timedelta(0):
                        msg = f"{taker.partner_id} would work {s.shift_id} and {other.shift_id} at the same time"
                    else:
                        msg = (f"{taker.partner_id} would have only {_hours(gap)} of rest between "
                               f"{first.shift_id} and {second.shift_id}")
                    fail((4, msg))
                if gap < timedelta(0):
                    fail((6, f"{taker.partner_id} is double booked: {s.label()} overlaps {other.label()}"))
                elif first.day == second.day:
                    fail((6, f"{taker.partner_id} is double booked: {s.label()} and {other.label()} on the same day"))
                elif first.shift_type == "closing" and second.shift_type == "opening" and gap < MIN_REST:
                    fail((6, f"{taker.partner_id} is double booked: closes {first.label()} then opens {second.label()}"))

        # Rule 5: opening and closing crews keep a key holder.
        for _, s in takes:
            if s.shift_type in ("opening", "closing"):
                if self._crew_has_key_holder(s, self.posted) and not self._crew_has_key_holder(s, after):
                    fail((5, f"The {s.start:%a %d %b} {s.shift_type} crew would have no key holder after {s.shift_id} moves"))

        # 40-hour weekly cap, for both partners.
        for partner in (requester, cover):
            for week in sorted({s.week for _, s in takes}):
                total = self._week_hours(partner.partner_id, week, after)
                if total > WEEKLY_CAP:
                    fail(("cap", f"{partner.partner_id} would reach {total:g} h in the week of {week:%d %b}"))

        if result.failures:
            result.decision = "Denied"
        return result

    def _missing_info(self, req: Request) -> list[str]:
        unclear = []
        if not req.covering_partner_id and not req.covering_partner_name:
            unclear.append("No covering partner")
        elif not req.covering_partner_id:
            unclear.append("Covering partner ID is missing")
        elif req.covering_partner_name == "":
            unclear.append("Covering partner name is missing")
        if req.swap_type == "trade":
            if not req.return_shift_id:
                unclear.append("Trade has no return shift")
            elif req.return_shift_id not in self.shifts:
                unclear.append(f"Return shift {req.return_shift_id} matches nothing on the schedule, may be a typo")
        return unclear

    def _validate(self, req: Request) -> list[str]:
        problems = []
        if req.covering_partner_id not in self.partners:
            problems.append(f"{req.covering_partner_id} is not on the schedule")
        if req.requesting_partner_id not in self.partners:
            problems.append(f"{req.requesting_partner_id} is not on the schedule")
        if req.shift_id not in self.shifts:
            problems.append(f"Shift {req.shift_id} does not exist")
        elif self.posted[req.shift_id] != req.requesting_partner_id:
            problems.append(f"{req.requesting_partner_id} is not scheduled on {req.shift_id}")
        if req.swap_type == "trade":
            if self.posted[req.return_shift_id] != req.covering_partner_id:
                problems.append(f"{req.covering_partner_id} is not scheduled on {req.return_shift_id}")
        elif req.swap_type != "giveaway":
            problems.append(f"Unknown swap type '{req.swap_type}'")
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
        f"**{counts['Approved']} Approved, {counts['Denied']} Denied, {counts['Pending']} Pending** "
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
        if rule == "info":
            print(f"    ? {msg}")
            continue
        print(f"    x Rule {rule if isinstance(rule, int) else RULES[rule]}"
              f"{' (' + RULES[rule] + ')' if isinstance(rule, int) else ''}: {msg}")
    for note in r.notes:
        print(f"    + {note}")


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
    print(f"\n{counts['Approved']} Approved, {counts['Denied']} Denied, {counts['Pending']} Pending")
    if not wanted and not args.no_write:
        write_results(results)
        print(f"Results written to {RESULTS_DIR.relative_to(HERE)}/swap_results.csv and swap_results.md")
    return 0


if __name__ == "__main__":
    sys.exit(main())
