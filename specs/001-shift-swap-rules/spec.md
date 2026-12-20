# Feature Specification: Shift Swap Rules

**Feature Branch**: `001-shift-swap-rules`

**Created**: 2026-12-20

**Status**: Draft

**Input**: Six swap rules from the store, applied to `Store Group Chat Swap Requests, Week of 7-13 Dec 2026.csv` and `Store Posted Schedule, 30 Nov - 13 Dec 2026.csv`. The full prompt is in the [README](../../README.md).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Get a decision on a swap request (Priority: P1)

A supervisor checks a swap request against the posted schedule and gets a decision with the reason, instead of relying on a thumbs-up in the group chat.

**Why this priority**: This is the core need. Of the 14 requests a supervisor gave a thumbs-up, 9 fail at least one rule.

**Independent Test**: Check the 37 requests and compare them with [Expected Results](#expected-results).

**Acceptance Scenarios**:

1. **Given** a covering partner with the same permissions, enough rest and hours within the cap, **When** the request is checked, **Then** it is Approved (SR-001).
2. **Given** a covering partner who would have 7 hours between shifts, **When** the request is checked, **Then** it is Blocked by Rule 1 (SR-009).
3. **Given** a covering partner with different permissions and no other failure, **When** the request is checked, **Then** it is Denied by Rule 2 (SR-005).
4. **Given** a supervisor shift and a covering partner trained only on bar and register, **When** the request is checked, **Then** it is Blocked by Rule 3 (SR-003).
5. **Given** a covering partner at 40 hours who would gain 6, **When** the request is checked, **Then** it is Blocked by Rule 5 (SR-022).

---

### User Story 2 - Stop requests that cannot be checked (Priority: P2)

A supervisor is told when a request is missing a covering partner, or names a partner or shift that is not on the schedule.

**Why this priority**: The other rules need a real partner and a real shift.

**Independent Test**: Check SR-007, SR-012 and SR-016. Each is Blocked by Rule 6 with a different reason.

**Acceptance Scenarios**:

1. **Given** no covering partner, **When** the request is checked, **Then** it is Blocked by Rule 6 (SR-007).
2. **Given** a covering partner who is not on the schedule, **When** the request is checked, **Then** it is Blocked by Rule 6 (SR-012).
3. **Given** a trade whose return shift does not exist, **When** the request is checked, **Then** it is Blocked by Rule 6 (SR-016, SHF-0317).

---

### User Story 3 - Let minors cover weekend shifts (Priority: P3)

A partner under 18 who is in school can take a Saturday or Sunday shift.

**Why this priority**: It affects two requests this week.

**Independent Test**: Check SR-014 and SR-035. Both are Approved.

**Acceptance Scenarios**:

1. **Given** a minor taking a Saturday shift and no other rule failing, **When** the request is checked, **Then** it is Approved (SR-014).
2. **Given** a trade where the requesting partner is a minor and takes a Saturday shift in return, **When** the request is checked, **Then** Rule 4 applies to that partner too (SR-035).

### Edge Cases

- Exactly 10 hours of rest passes Rule 1, and exactly 40 hours passes Rule 5.
- Overlapping shifts count as less than 10 hours of rest (SR-034).
- A short gap already on the posted schedule does not block a swap unless the swapped-in shift is part of it. P-118 already has a 7-hour gap between SHF-0277 and SHF-0283.
- A request can fail several rules. All of them are reported, except that a Rule 6 failure is reported alone.

## Requirements *(mandatory)*

### Functional Requirements

**The six rules**

- **FR-001 (Rule 1, rest)**: The swap MUST be Blocked if a shift either partner takes on would start less than 10 hours after their previous shift ends, or end less than 10 hours before their next shift starts.
- **FR-002 (Rule 2, permissions)**: The swap MUST be Denied if the two partners' permissions are not the same. Permissions are the four schedule fields `bar_trained`, `register_trained`, `key_holder` and `supervisor_trained`. If all four match, the swap is Approved, provided no other rule blocks it.
- **FR-003 (Rule 3, supervisor shifts)**: For a `shift_supervisor` shift, the swap MUST be Blocked if the partner taking it is bar and register trained but is not both a key holder and supervisor trained.
- **FR-004 (Rule 4, minors)**: A minor who is in school MUST be allowed to take a Saturday or Sunday shift. Rules 1, 2, 3, 5 and 6 still apply.
- **FR-005 (Rule 5, hours)**: The swap MUST be Blocked if either partner's Monday-Sunday total would exceed 40 hours after the swap.
- **FR-006 (Rule 6, valid request)**: The swap MUST be Blocked if any of these is true: no covering partner is named, the covering partner is not on the posted schedule, or the shift or return shift does not exist.

**How the rules combine**

- **FR-007**: Rule 6 MUST be checked first. If it fails, the other rules are not checked.
- **FR-008**: The result MUST be Blocked if Rule 1, 3, 5 or 6 fails, Denied if only Rule 2 fails, and Approved otherwise.
- **FR-009**: Each Blocked or Denied result MUST name every failed rule, and the partner or shift that caused it.
- **FR-010**: For a trade, rest and hours MUST be calculated after removing the shift each partner gives up and adding the one they take. For a giveaway, only the covering partner takes a shift.
- **FR-011**: Chat messages and supervisor reactions MUST NOT affect the result.

### Key Entities

- **Swap request**: Requesting partner, covering partner, type (giveaway or trade), shift and, for trades, return shift.
- **Scheduled shift**: Date, start, end, hours, role, station and assigned partner.
- **Partner**: Four permissions, minor status and weekly hours.
- **Decision**: Approved, Denied or Blocked, with the failed rules and reasons.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: All 37 requests get the decision and failed rules listed in Expected Results: 12 Approved, 10 Denied and 15 Blocked.
- **SC-002**: Every Denied or Blocked result states its reason.
- **SC-003**: No approved swap leaves a partner over 40 hours or with a swapped-in shift less than 10 hours from another.
- **SC-004**: Two people applying these rules to the same request reach the same decision.

### Expected Results

| Request | Decision | Rules failed | Reason |
|---------|----------|--------------|--------|
| SR-001 | Approved | - | |
| SR-002 | Approved | - | |
| SR-003 | Blocked | 2, 3 | P-107 is not a key holder or supervisor trained |
| SR-004 | Denied | 2 | P-113 is a key holder, P-115 is not |
| SR-005 | Denied | 2 | P-130 is not bar trained |
| SR-006 | Denied | 2 | P-119 is a key holder, P-117 is not |
| SR-007 | Blocked | 6 | No covering partner |
| SR-008 | Approved | - | |
| SR-009 | Blocked | 1 | P-124 would have 7 h before and 5 h after the shift |
| SR-010 | Denied | 2 | P-127 is a key holder, P-125 is not |
| SR-011 | Approved | - | |
| SR-012 | Blocked | 6 | P-131 is not on the schedule |
| SR-013 | Approved | - | |
| SR-014 | Approved | - | Minor taking a Saturday shift (Rule 4) |
| SR-015 | Approved | - | |
| SR-016 | Blocked | 6 | Return shift SHF-0317 does not exist |
| SR-017 | Blocked | 1 | P-114 would have 7 h before SHF-0197 |
| SR-018 | Blocked | 2, 3 | P-120 is not a key holder or supervisor trained |
| SR-019 | Denied | 2 | P-134 lacks bar, key holder and supervisor permissions |
| SR-020 | Approved | - | |
| SR-021 | Denied | 2 | P-102 is a key holder, P-106 is not |
| SR-022 | Blocked | 5 | P-136 would reach 46 h |
| SR-023 | Approved | - | |
| SR-024 | Blocked | 2, 3 | P-106 is not a key holder |
| SR-025 | Approved | - | |
| SR-026 | Blocked | 1 | P-112 would have 7 h after SHF-0212 |
| SR-027 | Denied | 2 | P-108 is a key holder, P-123 is not |
| SR-028 | Blocked | 6 | No covering partner |
| SR-029 | Blocked | 1 | P-112 would have 7 h before SHF-0280 |
| SR-030 | Denied | 2 | P-113 is a key holder, P-138 is not |
| SR-031 | Denied | 2 | P-108 is a key holder, P-107 is not |
| SR-032 | Approved | - | |
| SR-033 | Denied | 2 | P-132 is bar trained, P-130 is not |
| SR-034 | Blocked | 1 | P-114 would have 7 h after SHF-0251; P-124 would have overlapping shifts |
| SR-035 | Approved | - | Minor taking a Saturday shift (Rule 4) |
| SR-036 | Blocked | 6 | P-131 is not on the schedule |
| SR-037 | Blocked | 6 | No covering partner |

## Assumptions

- **Rule 1**: "Less than 10 hours" means rest between two shifts, not shift length or notice given.
- **Rule 2**: "Same permissions" means an exact match. Eight requests (SR-004, 006, 010, 021, 027, 030, 031, 033) are Denied only for this reason, although each partner is trained for the shift they would take. They would be Approved if the rule were "has the permissions the shift needs".
- **Rule 3**: This applies only to supervisor shifts. Applied to every shift, it would block ordinary barista swaps that Rule 2 approves, leaving 3 approvals instead of 12.
- **Rule 4**: This permits weekend shifts but does not override the other rules. The schedule has no school field, so every partner marked `is_minor` is treated as in school. The rules do not say whether a minor can take a weekday shift. Only SR-030 raises this, and Rule 2 already denies it.
- **Rule 6**: Any one of the three conditions is enough to block.
- Each request is checked against the posted schedule on its own. This week, the 12 approvals also hold when applied together.
- Shifts outside 30 Nov - 13 Dec are unknown, so rest before or after that period cannot be checked.
- Out of scope: finding a replacement partner, changing the schedule, and checking swaps against labor law.
