# Store Shift Swap Checker

`swap_checker.py` checks every shift swap request from the store group chat against the posted schedule, and decides whether it is **Approved**, **Denied** or **Pending**, with the reason.

**Result for the week of 7-13 Dec 2026: 12 Approved, 21 Denied, 4 Pending** out of 37 requests. The full list is [below](#results) and in [results/swap_results.md](results/swap_results.md), with a CSV copy in [results/swap_results.csv](results/swap_results.csv).

## Main prompt

> Claude, build a swap checker based on my rules in the swift swap rule check file which addresses following 1) So One that passes it is SHF-0179 and one that breaks it is SHF-0183. For one that breaks it, its SR-004 2) One that is not bar trained is SHF-0276 with SR-019 and one which is bar trained is SHF-0101 3) SHF-0213, SR-030, minor covering adults shift on weekdays is block 4) Can't request shift within 10 hour gap, 5 and 6 is For one with opening or closing shift with no key holder, it would be, SHF-0240 and Sr-025. The one with double booking is SR-017 and SHF-0189. It should hand me the swap checker with request result, read me, based off swap checker.

The "swift swap rule check file" is the rules spec, [specs/001-shift-swap-rules/spec.md](specs/001-shift-swap-rules/spec.md).

## How to run it

It needs only Python 3, with no packages to install.

```sh
python3 swap_checker.py                           # check all 37 requests and write results/
python3 swap_checker.py SR-004 SR-019             # check only the requests you name
python3 swap_checker.py --shift SHF-0179 --cover P-104
                                                  # check giving one shift to a partner
python3 -m unittest discover tests                # run the tests for every example below
```

The checker reads the two CSV files in this folder:

- **[Store Posted Schedule, 30 Nov - 13 Dec 2026.csv](<Store Posted Schedule, 30 Nov - 13 Dec 2026.csv>)**: 300 shifts for 39 partners, with times, permissions and minor status.
- **[Store Group Chat Swap Requests, Week of 7-13 Dec 2026.csv](<Store Group Chat Swap Requests, Week of 7-13 Dec 2026.csv>)**: 37 swap requests, showing who is asking, who would cover and which shifts are involved.

The same data is also loaded into Supabase (see `supabase/`).

## The rules

A **giveaway** moves one shift to the covering partner. A **trade** also moves the covering partner's return shift to the requesting partner. Each rule is checked for every partner who takes a shift, against the schedule as it would be after the swap.

| # | Rule | Fails when | Example that passes | Example that fails |
|---|------|------------|---------------------|--------------------|
| 1 | Same permissions | The two partners differ on bar trained, register trained, key holder or supervisor trained | SHF-0179 given to P-104, who has the same permissions as P-122 | **SR-004**, SHF-0183: P-113 is a key holder, P-115 is not |
| 2 | Trained for the shift | The partner taking a bar shift isn't bar trained, a register shift isn't register trained, or a supervisor shift isn't a key holder and supervisor trained | SHF-0101 given to P-102; P-122, who works it, is bar trained | **SR-019**, SHF-0276 trade: P-134 isn't bar trained but would take bar shift SHF-0290 |
| 3 | Minors on weekdays | A minor takes an adult's shift Monday to Friday. Weekends are allowed | SR-014 and SR-035: minors taking Saturday shifts | **SR-030**, SHF-0213 trade: minor P-138 would take adult P-113's Thursday closing |
| 4 | 10-hour rest gap | A partner would have less than 10 hours between the shift they take and another shift | SR-001 | **SR-017**, SHF-0189: P-114 would have 7 h between SHF-0189 and SHF-0197 |
| 5 | Key holder on opening and closing | The swap leaves an opening or closing crew with no key holder | **SR-025**, SHF-0240: P-109 isn't a key holder, but P-104 and P-127 still work that opening | SR-024: the Sat 12 Dec opening would have no key holder |
| 6 | No double booking | A partner would work overlapping shifts, two shifts in one day, or close and then open with less than 10 hours between | SR-001 | **SR-017**, SHF-0189: P-114 would close 8 Dec at 21:30 and open 9 Dec at 04:30 |

Two rules from the original spec are also kept:

- **40-hour cap**: Denied if either partner would work more than 40 hours from Monday to Sunday (SR-022: P-136 would reach 46 h).
- **Valid request**: Denied if a partner isn't on the schedule, a shift doesn't exist, or a shift isn't the named partner's (SR-012, 036). This is reported alone, because the other rules need a real partner and shift.

### How a decision is made

1. **Pending**: the request can't be decided until someone fixes its information. This is checked first. It applies when:
   - the covering partner's ID or name is missing (SR-007, 028, 037), or
   - it is a trade whose return shift is missing or matches nothing on the schedule, which may be a typo (SR-016).
2. **Denied**: the request is complete but fails any rule.
3. **Approved**: the request is complete and passes every rule, with or without a supervisor thumbs-up.

Every failed rule is listed with the partner or shift that caused it. Chat messages and supervisor thumbs-ups don't change the result.

## Results

| Decision | Requests |
|----------|----------|
| Approved (12) | SR-001, 002, 008, 011, 013, 014, 015, 020, 023, 025, 032, 035 |
| Denied (21) | SR-003, 004, 005, 006, 009, 010, 012, 017, 018, 019, 021, 022, 024, 026, 027, 029, 030, 031, 033, 034, 036 |
| Pending (4) | SR-007, 016, 028, 037 |

### All 37 requests

In "Rules failed", `info` means missing or mistyped information, `valid` means the valid request rule and `40h` means the 40-hour cap.

| Request | Shift | Decision | Rules failed | Reason |
|---------|-------|----------|--------------|--------|
| SR-001 | SHF-0153 | Approved | - |  |
| SR-002 | SHF-0271 ↔ SHF-0292 | Approved | - |  |
| SR-003 | SHF-0194 | Denied | 1, 2 | P-102 is a key holder, P-107 is not; P-102 is supervisor trained, P-107 is not; P-107 takes SHF-0194, a register supervisor shift, but is not a key holder or supervisor trained |
| SR-004 | SHF-0183 | Denied | 1 | P-113 is a key holder, P-115 is not |
| SR-005 | SHF-0232 | Denied | 1, 2 | P-116 is bar trained, P-130 is not; P-130 takes SHF-0232, a bar barista shift, but is not bar trained |
| SR-006 | SHF-0244 ↔ SHF-0266 | Denied | 1 | P-119 is a key holder, P-117 is not |
| SR-007 | SHF-0283 | Pending | info | No covering partner |
| SR-008 | SHF-0156 | Approved | - |  |
| SR-009 | SHF-0196 | Denied | 4, 6 | P-124 would have only 7 h of rest between SHF-0193 and SHF-0196; P-124 is double booked: closes SHF-0193 (Tue 08 Dec 15:30-21:30 closing) then opens SHF-0196 (Wed 09 Dec 04:30-10:30 opening); P-124 would have only 5 h of rest between SHF-0196 and SHF-0215; P-124 is double booked: SHF-0196 (Wed 09 Dec 04:30-10:30 opening) and SHF-0215 (Wed 09 Dec 15:30-21:30 closing) on the same day |
| SR-010 | SHF-0218 ↔ SHF-0239 | Denied | 1 | P-127 is a key holder, P-125 is not |
| SR-011 | SHF-0237 | Approved | - |  |
| SR-012 | SHF-0269 | Denied | valid | P-131 is not on the schedule |
| SR-013 | SHF-0155 ↔ SHF-0176 | Approved | - |  |
| SR-014 | SHF-0261 | Approved | - | Minor P-138 taking a weekend shift (SHF-0261) is allowed |
| SR-015 | SHF-0207 ↔ SHF-0272 | Approved | - |  |
| SR-016 | SHF-0225 ↔ SHF-0317 | Pending | info | Return shift SHF-0317 matches nothing on the schedule, may be a typo |
| SR-017 | SHF-0189 | Denied | 4, 6 | P-114 would have only 7 h of rest between SHF-0189 and SHF-0197; P-114 is double booked: closes SHF-0189 (Tue 08 Dec 15:30-21:30 closing) then opens SHF-0197 (Wed 09 Dec 04:30-10:30 opening) |
| SR-018 | SHF-0228 | Denied | 1, 2 | P-105 is a key holder, P-120 is not; P-105 is supervisor trained, P-120 is not; P-120 takes SHF-0228, a bar supervisor shift, but is not a key holder or supervisor trained |
| SR-019 | SHF-0290 ↔ SHF-0276 | Denied | 1, 2 | P-122 is bar trained, P-134 is not; P-122 is a key holder, P-134 is not; P-122 is supervisor trained, P-134 is not; P-134 takes SHF-0290, a bar barista shift, but is not bar trained |
| SR-020 | SHF-0289 ↔ SHF-0268 | Approved | - |  |
| SR-021 | SHF-0164 | Denied | 1 | P-102 is a key holder, P-106 is not |
| SR-022 | SHF-0234 | Denied | 40h | P-136 would reach 46 h in the week of 07 Dec |
| SR-023 | SHF-0177 ↔ SHF-0198 | Approved | - |  |
| SR-024 | SHF-0259 | Denied | 1, 2, 5 | P-101 is a key holder, P-106 is not; P-106 takes SHF-0259, a register supervisor shift, but is not a key holder; The Sat 12 Dec opening crew would have no key holder after SHF-0259 moves |
| SR-025 | SHF-0240 | Approved | - |  |
| SR-026 | SHF-0219 | Denied | 4, 6 | P-112 would have only 7 h of rest between SHF-0212 and SHF-0219; P-112 is double booked: closes SHF-0212 (Wed 09 Dec 15:30-21:30 closing) then opens SHF-0219 (Thu 10 Dec 04:30-10:30 opening) |
| SR-027 | SHF-0281 | Denied | 1 | P-108 is a key holder, P-123 is not |
| SR-028 | SHF-0186 | Pending | info | No covering partner |
| SR-029 | SHF-0277 | Denied | 4, 6 | P-112 would have only 7 h of rest between SHF-0277 and SHF-0280; P-112 is double booked: closes SHF-0277 (Sat 12 Dec 15:30-21:30 closing) then opens SHF-0280 (Sun 13 Dec 04:30-10:30 opening) |
| SR-030 | SHF-0213 ↔ SHF-0235 | Denied | 1, 3 | P-113 is a key holder, P-138 is not; P-138 is a minor taking adult P-113's weekday shift SHF-0235 (Thu 10 Dec 15:30-21:30 closing) |
| SR-031 | SHF-0247 ↔ SHF-0267 | Denied | 1 | P-108 is a key holder, P-107 is not |
| SR-032 | SHF-0173 ↔ SHF-0195 | Approved | - |  |
| SR-033 | SHF-0154 ↔ SHF-0178 | Denied | 1 | P-132 is bar trained, P-130 is not |
| SR-034 | SHF-0297 ↔ SHF-0263 | Denied | 4, 6 | P-124 would work SHF-0297 and SHF-0294 at the same time; P-124 is double booked: SHF-0297 (Sun 13 Dec 15:30-21:30 closing) overlaps SHF-0294 (Sun 13 Dec 13:30-21:30 closing); P-114 would have only 7 h of rest between SHF-0251 and SHF-0263; P-114 is double booked: closes SHF-0251 (Fri 11 Dec 13:30-21:30 closing) then opens SHF-0263 (Sat 12 Dec 04:30-10:30 opening) |
| SR-035 | SHF-0291 ↔ SHF-0264 | Approved | - | Minor P-140 taking a weekend shift (SHF-0264) is allowed |
| SR-036 | SHF-0201 | Denied | valid | P-131 is not on the schedule |
| SR-037 | SHF-0256 | Pending | info | No covering partner |

### What the pending requests need

- **SR-007, SR-028, SR-037**: a covering partner.
- **SR-016**: the right return shift. SHF-0317 doesn't exist, and P-111 has no Friday closing on the schedule. Their Friday shift is an opening, SHF-0241.

### Changes from the spec's expected results

The spec's [Expected Results](specs/001-shift-swap-rules/spec.md#expected-results) used Approved, Denied and Blocked. **Blocked is no longer used**: those requests are now Denied, or Pending if their information is missing or mistyped. The same 12 requests are Approved. This README describes the current rules where the two differ.

## Assumptions

- **Rule 1** requires an exact match of all four permissions, as in the spec.
- **Rule 2** extends the spec's supervisor shift rule to bar shifts: the partner must have the training the shift's station and role need.
- **Rule 3**: the schedule has no school field, so every partner marked `is_minor` is treated as in school. A minor may still take another minor's weekday shift.
- **Rule 5** looks at the whole crew, meaning everyone on the same day with the same shift type (opening or closing). A swap only fails if the crew had a key holder before the swap and wouldn't after it.
- **Rules 4 and 6** overlap on purpose: a close-then-open with under 10 hours fails both, as SR-017 shows.
- Each request is checked against the posted schedule on its own. Shifts outside 30 Nov - 13 Dec are unknown, so rest before or after that period can't be checked.

## Files

| File | What it is |
|------|------------|
| [swap_checker.py](swap_checker.py) | The checker |
| [tests/test_swap_checker.py](tests/test_swap_checker.py) | Tests for each rule example above, plus the totals |
| [results/swap_results.md](results/swap_results.md), [.csv](results/swap_results.csv) | The decision and reason for every request |
| [specs/001-shift-swap-rules/spec.md](specs/001-shift-swap-rules/spec.md) | The original rules spec |
| `supabase/` | Tables and seed data for the schedule and requests in Supabase |
