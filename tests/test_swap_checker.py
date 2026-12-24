"""Tests for swap_checker.py, built from the examples given for each rule.

Run with:  python3 -m unittest discover tests
"""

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


class RuleExamples(unittest.TestCase):
    def test_rule1_permissions_pass_shf_0179(self):
        # P-104 has the same four permissions as P-122, who works SHF-0179.
        r = check_shift("SHF-0179", "P-104")
        self.assertEqual(r.decision, "Approved")

    def test_rule1_permissions_break_sr_004_shf_0183(self):
        r = check("SR-004")
        self.assertEqual(r.request.shift_id, "SHF-0183")
        self.assertEqual(r.decision, "Denied")
        self.assertEqual(rules(r), {1})

    def test_rule2_not_bar_trained_sr_019_shf_0276(self):
        r = check("SR-019")
        self.assertEqual(r.request.return_shift_id, "SHF-0276")
        self.assertEqual(r.decision, "Denied")
        self.assertIn(2, rules(r))
        self.assertFalse(PARTNERS["P-134"].bar_trained)

    def test_rule2_bar_trained_shf_0101(self):
        r = check_shift("SHF-0101", "P-102")
        self.assertEqual(r.decision, "Approved")
        self.assertTrue(PARTNERS[SHIFTS["SHF-0101"].partner_id].bar_trained)

    def test_rule3_minor_weekday_sr_030_shf_0213(self):
        r = check("SR-030")
        self.assertEqual(r.request.shift_id, "SHF-0213")
        self.assertEqual(r.decision, "Denied")
        self.assertIn(3, rules(r))

    def test_rule3_minor_weekend_allowed(self):
        for rid in ("SR-014", "SR-035"):
            self.assertEqual(check(rid).decision, "Approved", rid)

    def test_rule4_and_rule6_sr_017_shf_0189(self):
        r = check("SR-017")
        self.assertEqual(r.request.shift_id, "SHF-0189")
        self.assertEqual(r.decision, "Denied")
        self.assertEqual(rules(r), {4, 6})

    def test_rule6_overlap_sr_034(self):
        self.assertIn(6, rules(check("SR-034")))

    def test_rule5_sr_025_shf_0240_crew_keeps_key_holder(self):
        # P-109 is not a key holder, but P-104 and P-127 still work that opening.
        r = check("SR-025")
        self.assertEqual(r.request.shift_id, "SHF-0240")
        self.assertNotIn(5, rules(r))
        self.assertFalse(PARTNERS["P-109"].key_holder)

    def test_rule5_sr_024_leaves_opening_without_key_holder(self):
        self.assertIn(5, rules(check("SR-024")))


class KeptRules(unittest.TestCase):
    def test_weekly_cap_sr_022(self):
        r = check("SR-022")
        self.assertEqual(rules(r), {"cap"})

    def test_invalid_requests_reported_alone(self):
        for rid in ("SR-012", "SR-036"):
            self.assertEqual(rules(check(rid)), {"valid"}, rid)
            self.assertEqual(check(rid).decision, "Denied", rid)


class Pending(unittest.TestCase):
    def test_no_covering_partner(self):
        for rid in ("SR-007", "SR-028", "SR-037"):
            self.assertEqual(rules(check(rid)), {"info"}, rid)
            self.assertEqual(check(rid).decision, "Pending", rid)

    def test_return_shift_matches_nothing_sr_016(self):
        r = check("SR-016")
        self.assertEqual(rules(r), {"info"})
        self.assertEqual(r.decision, "Pending")

    def test_covering_id_or_name_alone_is_not_enough(self):
        # SR-001 is Approved when complete.
        for blank in ("covering_partner_id", "covering_partner_name"):
            req = dataclasses.replace(REQUESTS["SR-001"], **{blank: ""})
            self.assertEqual(CHECKER.check(req).decision, "Pending", blank)


class Totals(unittest.TestCase):
    def test_counts(self):
        decisions = [CHECKER.check(r).decision for r in REQUESTS.values()]
        self.assertEqual(
            (decisions.count("Approved"), decisions.count("Denied"), decisions.count("Pending")),
            (12, 21, 4),
        )

    def test_approved_swaps_never_break_rest_or_cap(self):
        for r in REQUESTS.values():
            result = CHECKER.check(r)
            if result.decision == "Approved":
                self.assertEqual(result.failures, [], r.request_id)


if __name__ == "__main__":
    unittest.main()
