# Store Shift Swap Checker

`swap_checker.py` checks every shift swap request from the store group chat against the posted schedule, and decides whether it is **Approved**, **Denied** or **Blocked**, with the reason.

**Result for the week of 7-13 Dec 2026: 12 Approved, 7 Denied, 18 Blocked** out of 37 requests. The full list is in [results/swap_results.md](results/swap_results.md), with a CSV copy in [results/swap_results.csv](results/swap_results.csv).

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

- **40-hour cap**: Blocked if either partner would work more than 40 hours from Monday to Sunday (SR-022: P-136 would reach 46 h).
- **Valid request**: Blocked if no covering partner is named, a partner isn't on the schedule, a shift doesn't exist, or the shift isn't the requester's (SR-007, 012, 016, 028, 036, 037). This is checked first and reported alone, because the other rules need a real partner and shift.

### How a decision is made

- **Denied**: only Rule 1 fails. The partners are otherwise able to swap, but their permissions differ.
- **Blocked**: any other rule fails.
- **Approved**: nothing fails.

Every failed rule is listed with the partner or shift that caused it. Chat messages and supervisor thumbs-ups don't change the result.

## Results

| Decision | Requests |
|----------|----------|
| Approved (12) | SR-001, 002, 008, 011, 013, 014, 015, 020, 023, 025, 032, 035 |
| Denied (7) | SR-004, 006, 010, 021, 027, 031, 033 (Rule 1 only) |
| Blocked (18) | Rule 2: SR-003, 005, 018, 019, 024 · Rule 3: SR-030 · Rules 4 and 6: SR-009, 017, 026, 029, 034 · Rule 5: SR-024 · 40-hour cap: SR-022 · Invalid: SR-007, 012, 016, 028, 036, 037 |

Most Rule 2 requests also fail Rule 1.

### Changes from the spec's expected results

The spec's [Expected Results](specs/001-shift-swap-rules/spec.md#expected-results) gave 12 Approved, 10 Denied, 15 Blocked. Three requests move from Denied to Blocked under the new rules:

- **SR-005** and **SR-019**: P-130 and P-134 aren't bar trained but would take a bar shift (Rule 2).
- **SR-030**: a minor would take an adult's weekday shift (Rule 3).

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
