/** Rules of the stock check: what a tick, a loan and a status say together. No database access. */
import { runningNumber } from "@/lib/library-book-rules";

/** How a copy stands in a check. `none`: not part of it. */
export type StockState = "found" | "out" | "missing" | "here_out" | "here_lost" | "none";

export type StockCopy = {
  status: string;
  /** When the copy was entered in the ERP. All times as in the database, UTC. */
  createdAt: string;
  tickedAt: string | null;
  /** Given to somebody who has it now. */
  givenAt: string | null;
  /** Last taken back at the desk. */
  returnedAt: string | null;
};

/**
 * The desk goes on working during a check: a book returned since it began was seen, and one
 * given after its tick is with somebody rightly.
 */
export function stockState(c: StockCopy, startedAt: string): StockState {
  if (c.status === "issued") return c.tickedAt === null ? "out" : c.givenAt !== null && c.givenAt >= c.tickedAt ? "found" : "here_out";
  if (c.status === "lost" || c.status === "withdrawn") return c.tickedAt === null ? "none" : "here_lost";
  if (c.tickedAt !== null || (c.returnedAt !== null && c.returnedAt >= startedAt)) return "found";
  // Bought while the check goes on: nobody has to look for it.
  return c.createdAt > startedAt ? "none" : "missing";
}

/** Copies kept for a reservation are not marked lost here: whoever waits for one is told at the desk. */
export const canMarkLost = (status: string) => status === "available" || status === "damaged";

export type StockCount = { found: number; out: number; missing: number; look: number };
export const countStates = (states: readonly StockState[]): StockCount => {
  const n = (...of: StockState[]) => states.filter((x) => of.includes(x)).length;
  return { found: n("found", "here_out", "here_lost"), out: n("out"), missing: n("missing"), look: n("here_out", "here_lost") };
};

/** Changes whenever what the finish page shows changes. */
export function finishSign(doneClassIds: readonly number[], missingIds: readonly number[]): string {
  let h = 7;
  for (const n of [...[...doneClassIds].sort((a, b) => a - b), -1, ...[...missingIds].sort((a, b) => a - b)]) h = (h * 31 + n + 2) % 2147483647;
  return `${doneClassIds.length}-${missingIds.length}-${h}`;
}

/** How many checks in a row a copy was not found in, this one too. */
export const missingAgain = (last: { state: string; times: number } | undefined) => (last?.state === "missing" ? last.times + 1 : 1);

export const timesText = (times: number) => (times < 2 ? null : times === 2 ? "Also not found last time" : `Not found ${times} times in a row`);

/** Along the shelf: by the running number at the end. */
export function byRunningNumber(a: { accessionNo: string }, b: { accessionNo: string }): number {
  const [x, y] = [runningNumber(a.accessionNo) ?? Infinity, runningNumber(b.accessionNo) ?? Infinity];
  return x === y ? a.accessionNo.localeCompare(b.accessionNo, undefined, { numeric: true }) : x - y;
}

/** What a check is about, for its line in the list. */
export function scopeText(classes: readonly string[], whole: boolean): string {
  if (whole) return "Whole library";
  const all = classes.join(", ");
  return all.length <= 150 ? all : `${classes.length} classes`;
}
