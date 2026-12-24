# Store Shift Swap Board

**Live board: https://st-swap.vercel.app** (or open `Shift Swap Board.webloc` in this folder)

Every shift swap request is checked against the posted schedule and is **Approved**, **Blocked** or **Pending**, with the rule ID and the reason.

**Week of 7-13 Dec 2026: 17 Approved, 15 Blocked, 5 Pending** out of 37 requests. The [full list](#all-37-decisions) is below.

## What a blocked result looks like

A manager enters a new swap, and R1 blocks it because the partner would have only 7 hours of rest:

![New swap form showing a Blocked result under R1](docs/blocked-new-swap.png)

A blocked request in the decisions list:

![Decisions list showing SR-017 Blocked under R1](docs/blocked-decision.png)

## The board

Anyone with the link can view the board. Changing anything needs the manager passcode, which is `BOARD_PASSCODE` in `.env.local` (not in git).

- **Decisions** lists all 37 original requests from Supabase. Use **Show** for late requests and new swaps, and the count buttons to filter by status.
- **Approval board** is where a manager puts an approved swap on the schedule, approves one over 40 hours, fills in a missing cover or return shift, or blocks a swap.
- **New swap** checks a swap against the rules as the manager fills it in, then saves it with its result.

Putting a swap on the schedule rechecks every other open request, and open boards update by themselves.

## The rules

R1-R6 come from the late requests file. The rest are kept from the first version of the checker.

| Rule ID | Rule | If broken |
|---------|------|-----------|
| R1 | At least 10 hours of rest between shifts | Blocked, always |
| R2 | A supervisor shift needs a supervisor-trained partner | Blocked |
| R3 | A supervisor shift needs a key holder, and an opening or closing crew can't lose its last one | Blocked |
| R4 | Trained for the station (bar or register) | Blocked |
| R5 | Minors can't start before 06:00 | Blocked |
| R6 | At most 40 hours, Monday to Sunday | Pending, for the store manager |
| Weekday | A minor can't take an adult's weekday shift | Blocked |
| One a day | One shift per partner per day | Blocked |
| Valid | The partners and shifts are on the schedule | Blocked |
| Info | A covering partner is named, and a trade has a real return shift | Pending |
| Manager | A manager blocked the swap on the board | Blocked |

A swap that breaks R6 and another rule is Blocked. Chat messages and supervisor thumbs-ups don't change the result.

The original [rules spec](specs/001-shift-swap-rules/spec.md) numbers its rules differently and required both partners to have identical permissions. This README is the current version.

## All 37 decisions

Written by `swap_checker.py`. The board starts from the same results, and they change there as managers put swaps on the schedule.

| Request | Shift | Decision | Rules failed | Reason |
|---------|-------|----------|--------------|--------|
| SR-001 | SHF-0153 | Approved | - |  |
| SR-002 | SHF-0271 ↔ SHF-0292 | Approved | - |  |
| SR-003 | SHF-0194 | Blocked | R2, R3 | Keisha Monroe isn't supervisor trained, and SHF-0194 is a shift supervisor shift. Keisha Monroe isn't a key holder, and SHF-0194 is a shift supervisor shift. |
| SR-004 | SHF-0183 | Approved | - |  |
| SR-005 | SHF-0232 | Blocked | R4 | Ethan Morales isn't bar trained, and SHF-0232 is a bar shift. |
| SR-006 | SHF-0244 ↔ SHF-0266 | Approved | - |  |
| SR-007 | SHF-0283 | Pending | Info | No covering partner is named yet. |
| SR-008 | SHF-0156 | Approved | - |  |
| SR-009 | SHF-0196 | Blocked | R1, One a day | Andre Baptiste would have only 7 hours of rest between Tue 8 Dec 15:30-21:30 (SHF-0193) and Wed 9 Dec 04:30-10:30 (SHF-0196). The minimum is 10. Andre Baptiste would have only 5 hours of rest between Wed 9 Dec 04:30-10:30 (SHF-0196) and Wed 9 Dec 15:30-21:30 (SHF-0215). The minimum is 10. Andre Baptiste would work two shifts on Wed 9 Dec. |
| SR-010 | SHF-0218 ↔ SHF-0239 | Approved | - |  |
| SR-011 | SHF-0237 | Approved | - |  |
| SR-012 | SHF-0269 | Blocked | Valid | Owen Castellanos (P-131) isn't on the schedule. |
| SR-013 | SHF-0155 ↔ SHF-0176 | Approved | - |  |
| SR-014 | SHF-0261 | Blocked | R5 | Zoe Castillo can't start at 04:30. Minors start at 06:00 or later. |
| SR-015 | SHF-0207 ↔ SHF-0272 | Approved | - |  |
| SR-016 | SHF-0225 ↔ SHF-0317 | Pending | Info | Return shift SHF-0317 isn't on the schedule. It may be a typo. |
| SR-017 | SHF-0189 | Blocked | R1 | Mateo Herrera would have only 7 hours of rest between Tue 8 Dec 15:30-21:30 (SHF-0189) and Wed 9 Dec 04:30-10:30 (SHF-0197). The minimum is 10. |
| SR-018 | SHF-0228 | Blocked | R2, R3 | Darnell Hayes isn't supervisor trained, and SHF-0228 is a shift supervisor shift. Darnell Hayes isn't a key holder, and SHF-0228 is a shift supervisor shift. |
| SR-019 | SHF-0290 ↔ SHF-0276 | Blocked | R4 | Simone Laurent isn't bar trained, and SHF-0290 is a bar shift. |
| SR-020 | SHF-0289 ↔ SHF-0268 | Approved | - |  |
| SR-021 | SHF-0164 | Approved | - |  |
| SR-022 | SHF-0234 | Pending | R6 | Lily Harrington would reach 46 hours in the week of Mon 7 Dec. Over 40 needs the store manager. |
| SR-023 | SHF-0177 ↔ SHF-0198 | Approved | - |  |
| SR-024 | SHF-0259 | Blocked | R3 | Bryce Halvorsen isn't a key holder, and SHF-0259 is a shift supervisor shift. The Sat 12 Dec opening crew would have no key holder. |
| SR-025 | SHF-0240 | Approved | - |  |
| SR-026 | SHF-0219 | Blocked | R1 | Caleb Fitzgerald would have only 7 hours of rest between Wed 9 Dec 15:30-21:30 (SHF-0212) and Thu 10 Dec 04:30-10:30 (SHF-0219). The minimum is 10. |
| SR-027 | SHF-0281 | Approved | - |  |
| SR-028 | SHF-0186 | Pending | Info | No covering partner is named yet. |
| SR-029 | SHF-0277 | Blocked | R1 | Caleb Fitzgerald would have only 7 hours of rest between Sat 12 Dec 15:30-21:30 (SHF-0277) and Sun 13 Dec 04:30-10:30 (SHF-0280). The minimum is 10. |
| SR-030 | SHF-0213 ↔ SHF-0235 | Blocked | Weekday | Zoe Castillo can't take an adult's weekday shift. Minors can on weekends. |
| SR-031 | SHF-0247 ↔ SHF-0267 | Approved | - |  |
| SR-032 | SHF-0173 ↔ SHF-0195 | Approved | - |  |
| SR-033 | SHF-0154 ↔ SHF-0178 | Approved | - |  |
| SR-034 | SHF-0297 ↔ SHF-0263 | Blocked | R1, One a day | Andre Baptiste would work two shifts at once: Sun 13 Dec 13:30-21:30 (SHF-0294) and Sun 13 Dec 15:30-21:30 (SHF-0297). Andre Baptiste would work two shifts on Sun 13 Dec. Mateo Herrera would have only 7 hours of rest between Fri 11 Dec 13:30-21:30 (SHF-0251) and Sat 12 Dec 04:30-10:30 (SHF-0263). The minimum is 10. |
| SR-035 | SHF-0291 ↔ SHF-0264 | Blocked | R5 | Ava Patel can't start at 04:30. Minors start at 06:00 or later. |
| SR-036 | SHF-0201 | Blocked | Valid | Owen Castellanos (P-131) isn't on the schedule. |
| SR-037 | SHF-0256 | Pending | Info | No covering partner is named yet. |

### What the pending requests need

- **SR-007, SR-028, SR-037**: a covering partner.
- **SR-016**: the right return shift. SHF-0317 doesn't exist.
- **SR-022**: the store manager's approval to go over 40 hours.

## Running it

```sh
python3 swap_checker.py                    # check all 37 requests and write results/
python3 swap_checker.py SR-004 SR-019      # check only the requests you name
python3 swap_checker.py --shift SHF-0179 --cover P-104
python3 -m unittest discover tests         # test the checker

npm install
npm run dev                                # run the board locally
npm test                                   # test the board's rules, and that they match swap_checker.py
npm run import-data                        # upload the CSV files to Supabase and reload the tables
vercel deploy --prod                       # publish
```

The rules exist twice: in `swap_checker.py` for the command line and `lib/rules.ts` for the board. Change both together, raise `RULESET` in `lib/rules.ts`, run the checker, then run both test commands.

## Where the data is

| Supabase | What it holds |
|----------|---------------|
| Storage bucket `store-data` (private) | The three original CSV files |
| `posted_schedule` | 300 shifts for 39 partners |
| `swap_requests` | The 37 original requests, 10 late requests and new swaps |
| `swap_checks` | The status, rule IDs and reason for every request |
| `swap_decisions`, `swap_fixes` | What managers decided or filled in |

## Assumptions

- Every partner marked `is_minor` is treated as in school. A minor may take another minor's weekday shift.
- R3 looks at everyone on the same day with the same shift type. It only fails if the crew had a key holder before the swap.
- Shifts outside 30 Nov - 13 Dec are unknown, so rest before or after that period can't be checked.

## Original prompt for the checker

> Claude, build a swap checker based on my rules in the swift swap rule check file which addresses following 1) So One that passes it is SHF-0179 and one that breaks it is SHF-0183. For one that breaks it, its SR-004 2) One that is not bar trained is SHF-0276 with SR-019 and one which is bar trained is SHF-0101 3) SHF-0213, SR-030, minor covering adults shift on weekdays is block 4) Can't request shift within 10 hour gap, 5 and 6 is For one with opening or closing shift with no key holder, it would be, SHF-0240 and Sr-025. The one with double booking is SR-017 and SHF-0189. It should hand me the swap checker with request result, read me, based off swap checker.

## Prompt for the live board

These are the exact prompts, given to Claude Code in this order.

**1. Build the board**

> claude, Design and build a live shift swap approval board with store data in CSV files and by connecting them to vercel. Store data must be uploaded in supabase files and live shift swap approval board must be build with next.JS.

Claude Code then asked which rules to use and who can open the board. The answers were:

> Accept late file rules with read me rules and make sure for requests similar to AC-02, if its less than 10 hours rest, block them due to violation of R1 rule.

> Anyone can open it

Follow-up:

> And bring me vercel link on my folder.

**2. Update the board**

> claude, adjust a live shift swap approval board already built with store data in CSV files and by connecting them to vercel. Store data must be uploaded in supabase files and live shift swap approval board must be build with next.JS. The board should list all 37 decisions from supabase and uses that checker. Also create a new swap form for manager wth required checks against R1 to R6 and decides on approval or denial. Status words for project can be approved, blocked or pending, replace denial with blocked and show the rule ID and reason. Claude code should hand back the updated live shift swap approval board so I can check it out and test it. Make sure it deploys it to my linked vercel project at the end which is https://st-swap.vercel.app

Follow-up:

> Also show me screenshot of blocked result in README.
