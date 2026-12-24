import { readdirSync, readFileSync } from "node:fs";
import { parse } from "csv-parse/sync";
import { describe, expect, it } from "vitest";
import { partnersFrom, Store, type Shift, type SwapRequest } from "../../lib/rules";

const csv = (prefix: string): Record<string, string>[] =>
  parse(readFileSync(readdirSync(".").find((n) => n.startsWith(prefix) && n.endsWith(".csv"))!), { columns: true, bom: true });
const bool = (v: string) => v === "true";
const rows = csv("Store Posted Schedule").map((r) => ({
  ...r, shift_hours: Number(r.shift_hours), is_minor: bool(r.is_minor), bar_trained: bool(r.bar_trained),
  register_trained: bool(r.register_trained), key_holder: bool(r.key_holder), supervisor_trained: bool(r.supervisor_trained),
})) as any[];
const store = new Store(rows as Shift[], partnersFrom(rows));
const requests = new Map(csv("Store Group Chat").map((r) => [r.request_id, r as unknown as SwapRequest]));
const late = csv("Late Swap");
const run = (id: string, base = store.posted()) => store.check(requests.get(id)!, base);

describe("late requests file", () => {
  it.each(late)("$case_id is $expected_status $expected_rule_ids", (r) => {
    const got = store.check(r as unknown as SwapRequest, store.posted());
    expect(got.status).toBe(r.expected_status);
    // README-only rules may also fire; the R-rules must match exactly.
    const ids = [...new Set(got.findings.map((f) => f.rule).filter((x) => /^R\d$/.test(x)))].sort();
    expect(ids).toEqual(r.expected_rule_ids.split(/[;,|\s]+/).filter(Boolean).sort());
  });
});

describe("the 37 original requests", () => {
  // results/swap_results.csv is written by swap_checker.py.
  const checker = parse(readFileSync("results/swap_results.csv"), { columns: true }) as Record<string, string>[];
  it("covers all 37", () => expect(checker).toHaveLength(37));
  it.each(checker)("$request_id matches swap_checker.py", (r) => {
    const { status, findings } = run(r.request_id);
    expect(status).toBe(r.decision.toLowerCase());
    expect([...new Set(findings.map((f) => f.rule))].join(", ") || "-").toBe(r.rules_failed);
    expect(findings.map((f) => f.text).join(" ")).toBe(r.reason);
  });
});

describe("R1", () => {
  it("blocks every request leaving under 10 hours of rest", () => {
    for (const id of ["SR-009", "SR-017", "SR-026", "SR-029", "SR-034"]) {
      expect(run(id).status, id).toBe("blocked");
      expect(run(id).findings.map((f) => f.rule), id).toContain("R1");
    }
  });
});

describe("swaps put on the schedule", () => {
  it("change what later requests are checked against", () => {
    const req = requests.get("SR-001")!;
    const after = store.apply(req, store.posted());
    expect(run("SR-001").status).toBe("approved");
    expect(run("SR-001", after).findings[0].rule).toBe("Valid");
  });
});
