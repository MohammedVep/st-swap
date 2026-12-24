// Uploads the store CSV files to Supabase Storage, then loads the tables from those
// uploaded copies. Safe to run again: rows are matched on their ID.
import { readdir, readFile } from "node:fs/promises";
import { createClient } from "@supabase/supabase-js";
import { parse } from "csv-parse/sync";

const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, {
  auth: { persistSession: false },
});
const root = new URL("../", import.meta.url);
const names = await readdir(root);
const ok = ({ data, error }) => {
  if (error) throw new Error(error.message);
  return data;
};

const request = (source) => (r) => {
  const { case_id, expected_status, expected_rule_ids, expected_reason, ...row } = r;
  return { ...row, request_id: row.request_id ?? case_id, source };
};
const FILES = [
  { prefix: "Store Posted Schedule", key: "posted-schedule.csv", table: "posted_schedule", id: "shift_id", map: (r) => r },
  { prefix: "Store Group Chat Swap Requests", key: "swap-requests.csv", table: "swap_requests", id: "request_id", map: request("export") },
  { prefix: "Late Swap Requests", key: "late-swap-requests.csv", table: "swap_requests", id: "request_id", map: request("late") },
];

for (const f of FILES) {
  const name = names.find((n) => n.startsWith(f.prefix) && n.endsWith(".csv"));
  if (!name) throw new Error(`No CSV starting with "${f.prefix}"`);
  const bucket = db.storage.from("store-data");
  ok(await bucket.upload(f.key, await readFile(new URL(encodeURIComponent(name), root)), { contentType: "text/csv", upsert: true }));
  const text = await ok(await bucket.download(f.key)).text();
  const rows = parse(text, { columns: true, bom: true, skip_empty_lines: true }).map((r) =>
    f.map(Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v.trim() === "" ? null : v]))));
  ok(await db.from(f.table).upsert(rows, { onConflict: f.id }));
  console.log(`${name}\n  -> storage store-data/${f.key}, ${rows.length} rows -> ${f.table}`);
}
