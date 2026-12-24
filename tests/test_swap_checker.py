"""Tests for swap_checker.py: the late file's expected results, and one example per rule.

Run with:  python3 -m unittest discover tests
"""

import csv
import dataclasses
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import swap_checker as sc  # noqa: E402

SHIFTS, PARTNERS = sc.load_schedule()
CHECKER = sc.SwapChecker(SHIFTS, PARTNERS)
REQUESTS = {r.request_id: r for r in sc.load_requests()}


def check(request_id):
    return CHECKER.check(REQUESTS[request_id])


def check_shift(shift_id, cover):
    owner = SHIFTS[shift_id].partner_id
    return CHECKER.check(sc.Request("CHECK", owner, cover, "giveaway", shift_id, ""))


def rules(result):
    return {rule for rule, _ in result.failures}


class LateRequests(unittest.TestCase):
    def test_every_case_matches_its_expected_result(self):
        with open(sc.LATE_CSV, newline="", encoding="utf-8-sig") as f:
            expected = list(csv.DictReader(f))
        for req, row in zip(sc.load_requests(sc.LATE_CSV), expected, strict=True):
            with self.subTest(req.request_id):
                r = CHECKER.check(req)
                self.assertEqual(r.decision.lower(), row["expected_status"])
                got = {x for x in rules(r) if x[0] == "R" and x[1:].isdigit()}
                self.assertEqual(got, set(row["expected_rule_ids"].split()))


class RuleExamples(unittest.TestCase):
    def assertDecision(self, result, decision, *failed):
        self.assertEqual((result.decision, rules(result)), (decision, set(failed)))

    def test_r1_under_10_hours_always_blocks(self):
        self.assertDecision(check("SR-017"), "Blocked", "R1")
        for rid in ("SR-009", "SR-026", "SR-029", "SR-034"):
            self.assertEqual(check(rid).decision, "Blocked", rid)
            self.assertIn("R1", rules(check(rid)), rid)

    def test_r2_r3_supervisor_shift(self):
        self.assertDecision(check("SR-003"), "Blocked", "R2", "R3")

    def test_r3_opening_without_key_holder(self):
        self.assertIn("The Sat 12 Dec opening crew would have no key holder.", check("SR-024").reason)

    def test_r3_crew_keeps_another_key_holder_sr_025(self):
        self.assertDecision(check("SR-025"), "Approved")

    def test_r4_bar_trained(self):
        self.assertIn("R4", rules(check("SR-019")))
        self.assertDecision(check_shift("SHF-0101", "P-102"), "Approved")

    def test_r5_minor_before_six(self):
        for rid in ("SR-014", "SR-035"):
            self.assertDecision(check(rid), "Blocked", "R5")

    def test_minor_weekday_sr_030(self):
        self.assertDecision(check("SR-030"), "Blocked", "Weekday")

    def test_r6_over_40_hours_is_pending(self):
        self.assertDecision(check("SR-022"), "Pending", "R6")

    def test_unknown_partner_reported_alone(self):
        for rid in ("SR-012", "SR-036"):
            self.assertDecision(check(rid), "Blocked", "Valid")

    def test_missing_information_is_pending(self):
        for rid in ("SR-007", "SR-016", "SR-028", "SR-037"):
            self.assertDecision(check(rid), "Pending", "Info")
        for blank in ("covering_partner_id", "covering_partner_name"):
            req = dataclasses.replace(REQUESTS["SR-001"], **{blank: ""})
            self.assertDecision(CHECKER.check(req), "Pending", "Info")

    def test_totals(self):
        decisions = [check(rid).decision for rid in REQUESTS]
        self.assertEqual([decisions.count(d) for d in sc.DECISIONS], [17, 15, 5])


if __name__ == "__main__":
    unittest.main()
