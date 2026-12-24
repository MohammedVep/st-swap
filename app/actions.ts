"use server";
import { refresh } from "next/cache";
import { db, loadBoard, type Draft } from "@/lib/board";
import type { Check, Status } from "@/lib/rules";
import { isManager, signIn, signOut } from "@/lib/session";

type Result = { error?: string; id?: string };
const LOCKED: Result = { error: "Enter the manager passcode first." };

async function write(version: number, action: string, id: string, data: object = {}): Promise<Result> {
  const { data: saved, error } = await db().rpc("board_write", { p_version: version, p_action: action, p_request_id: id, p_data: data });
  refresh();
  if (!error) return { id: saved };
  if (error.message.includes("stale_board")) return { error: "The board just changed. Check the request again and retry." };
  console.error("board_write failed", action, id, error.message);
  return { error: "That didn't save. Try again." };
}

export async function decide(id: string, decision: "approved" | "blocked", seen: Status): Promise<Result> {
  if (!(await isManager())) return LOCKED;
  if (decision !== "approved" && decision !== "blocked") return { error: "Unknown decision." };
  const board = await loadBoard();
  const req = board.request(id);
  if (!req) return { error: "That request doesn't exist." };
  if (board.isDecided(id)) { refresh(); return { error: "Someone already decided this request." }; }
  const { status, findings } = board.check(req);
  if (status !== seen) { refresh(); return { error: "The rule check for this request just changed. Read it again before deciding." }; }
  if (status === "blocked") return { error: "The rules already block this request." };
  if (decision === "approved" && ( findings.some((f) => f.rule === "Info")))
    return { error: "This request can't go on the schedule until its details are complete." };
  return write(board.version, "decide", id, {
    decision, check_status: status, covering_partner_id: req.covering_partner_id, return_shift_id: req.return_shift_id,
    findings: decision === "blocked" ? [{ rule: "Manager", text: "Blocked by the manager." }, ...findings] : findings,
  });
}

export async function reopen(id: string): Promise<Result> {
  if (!(await isManager())) return LOCKED;
  const board = await loadBoard();
  const conflict = board.reopenConflict(id);
  if (conflict) return { error: `${conflict} depends on this swap. Reopen ${conflict} first.` };
  return write(board.version, "reopen", id);
}

/** Fill in the missing cover or return shift on a pending request. */
export async function fix(id: string, value: string): Promise<Result> {
  if (!(await isManager())) return LOCKED;
  const board = await loadBoard();
  const req = board.request(id);
  if (!req || board.isDecided(id)) return { error: "This request is no longer open." };
  const options = board.options(req);
  if (!options?.items.some((o) => o.id === value)) { refresh(); return { error: "That choice no longer passes the rules." }; }
  return write(board.version, "fix", id, options.kind === "cover" ? { covering_partner_id: value } : { return_shift_id: value });
}

export async function clearFix(id: string): Promise<Result> {
  if (!(await isManager())) return LOCKED;
  const board = await loadBoard();
  if (board.isDecided(id)) return { error: "This request is no longer open." };
  return write(board.version, "clear_fix", id);
}

const asDraft = (d: Draft): Draft => ({
  from: String(d.from), shift: String(d.shift), type: String(d.type), to: String(d.to), back: String(d.back), note: String(d.note).trim().slice(0, 500),
});

/** Check a new swap against the rules without saving it. */
export async function checkDraft(draft: Draft): Promise<Result & { check?: Check }> {
  if (!(await isManager())) return LOCKED;
  const board = await loadBoard();
  return { check: board.check(board.draft(asDraft(draft))) };
}

/** Save a new swap. The result shown must still be the result when it is saved. */
export async function createSwap(draft: Draft, seen: Status): Promise<Result> {
  if (!(await isManager())) return LOCKED;
  const d = asDraft(draft);
  const board = await loadBoard();
  const req = board.draft(d);
  if (!["giveaway", "trade"].includes(d.type) || board.current.get(d.shift) !== d.from)
    return { error: "Choose a partner and one of their shifts." };
  if (board.check(req).status !== seen) return { error: "The result just changed because the board changed. Check it again." };
  return write(board.version, "create", "NEW", { ...req, chat_message: d.note });
}

export async function removeSwap(id: string): Promise<Result> {
  if (!(await isManager())) return LOCKED;
  const board = await loadBoard();
  if (!board.isRemovable(id)) return { error: "Only an open request added on this board can be deleted." };
  return write(board.version, "remove", id);
}

export async function unlock(passcode: string): Promise<Result> {
  if (await signIn(String(passcode).trim())) { refresh(); return {}; }
  await new Promise((r) => setTimeout(r, 800));
  return { error: "That passcode isn't right." };
}

export async function lock() {
  await signOut();
  refresh();
}
