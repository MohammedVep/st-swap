# Store Shift Swap Rules

Rules for deciding whether a shift swap requested in the store group chat can go ahead. The full rules and the result for every request are in the [spec](specs/001-shift-swap-rules/spec.md).

## Main prompt

> Claude,  based on both files, Store Group Chat Swap Requests, Week of 7-13 Dec 2026.csv and Store Posted Schedule, 30 Nov - 13 Dec 2026.csv, write swap rules spec based on the following below: 1) If its less than 10 hours, block the swap, 2) if the person who would cover has same permissions as person who requested shift swap, than approve it, otherwide deny the request. 3) If bar and register is true, but key holder and supervisor trained is false, block the swap request. 4) If minor covering on weekends is in school, approve the swap 5) block swap if either persons weekly total exceeds 40 hour cap 6) block the swap if there is no covering partner, not in schedule and shift does not exist. Also put my main prompt in my README with explaination on what I checked based on following - I placed the two files on the first line.

## What was checked

The two files named on the first line of the prompt:

- **[Store Group Chat Swap Requests, Week of 7-13 Dec 2026.csv](<Store Group Chat Swap Requests, Week of 7-13 Dec 2026.csv>)**: 37 swap requests, showing who is asking, who would cover and which shifts are involved.
- **[Store Posted Schedule, 30 Nov - 13 Dec 2026.csv](<Store Posted Schedule, 30 Nov - 13 Dec 2026.csv>)**: 300 shifts for 39 partners, with times, permissions, minor status and weekly hours.

Each request was matched to the schedule by shift ID and partner ID, then checked against the six rules:

| Rule | What was checked | Requests affected |
|------|------------------|-------------------|
| 1. Rest | Each partner has at least 10 hours between a swapped-in shift and their other shifts | Blocked: SR-009, 017, 026, 029, 034 |
| 2. Permissions | Both partners have the same bar, register, key holder and supervisor permissions | Denied: SR-004, 005, 006, 010, 019, 021, 027, 030, 031, 033. Also failed by SR-003, 018, 024 |
| 3. Supervisor shifts | A partner taking a supervisor shift is a key holder and supervisor trained | Blocked: SR-003, 018, 024 |
| 4. Minors | A minor in school is taking a Saturday or Sunday shift | Approved: SR-014, 035 |
| 5. Weekly hours | Neither partner goes over 40 hours after the swap | Blocked: SR-022 |
| 6. Valid request | A covering partner is named and on the schedule, and the shifts exist | Blocked: SR-007, 012, 016, 028, 036, 037 |

**Result: 12 approved, 10 denied, 15 blocked.**

Some rules needed interpreting, such as applying Rule 3 only to supervisor shifts. Those choices are listed under [Assumptions](specs/001-shift-swap-rules/spec.md#assumptions).
