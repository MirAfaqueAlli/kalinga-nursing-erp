/**
 * Pure rules for Day Close (the cash book of each person) and online settlements.
 * Amounts are integer paise.
 */

import { rupees } from "@/lib/fees-overview-rules";
import { formatIndiaDate, isValidIsoDate } from "@/lib/leave-rules";
import { formatIstDateTime } from "@/lib/notice-rules";
import { CREDIT_TRANSFER_MODE } from "@/lib/refund-rules";
import type { XlsxSheet } from "@/lib/xlsx-write";

/** Notes and coins in circulation, in rupees (₹2000 withdrawn from circulation in 2023). */
export const DENOMINATIONS = [500, 200, 100, 50, 20, 10, 5, 2, 1] as const;

export type CounterRow = {
  mode: string | null;
  modeLabel: string;
  amountPaise: number;
  gatewayStatus: string | null;
};

/** Counter money only: not online gateway payments, not internal credit transfers. */
export function isCounterMoney(row: { mode: string | null; gatewayStatus: string | null }): boolean {
  if (row.gatewayStatus === "paid_online" || row.gatewayStatus === "credit_transfer") return false;
  if (row.mode === CREDIT_TRANSFER_MODE) return false;
  return true;
}

export type ModeSummary = {
  mode: string;
  label: string;
  count: number;
  collectedPaise: number;
  refundedPaise: number;
  netPaise: number;
};

/** Collections and refund pay-outs per mode for one collector's day; cash expected in the drawer. */
export function summariseCounterDay(rows: readonly CounterRow[]): {
  modes: ModeSummary[];
  paymentCount: number;
  expectedCashPaise: number;
} {
  const byMode = new Map<string, ModeSummary>();
  let paymentCount = 0;
  for (const r of rows) {
    if (!isCounterMoney(r)) continue;
    const mode = r.mode ?? "cash";
    const cur = byMode.get(mode) ?? { mode, label: r.modeLabel, count: 0, collectedPaise: 0, refundedPaise: 0, netPaise: 0 };
    cur.count += 1;
    if (r.amountPaise >= 0) cur.collectedPaise += r.amountPaise;
    else cur.refundedPaise += -r.amountPaise;
    cur.netPaise += r.amountPaise;
    byMode.set(mode, cur);
    paymentCount += 1;
  }
  const modes = [...byMode.values()].sort((a, b) => (a.mode === "cash" ? -1 : b.mode === "cash" ? 1 : a.label.localeCompare(b.label)));
  return { modes, paymentCount, expectedCashPaise: byMode.get("cash")?.netPaise ?? 0 };
}

/** Total of a denomination count, in paise. Unknown denominations and bad counts are rejected. */
export function denominationTotalPaise(counts: Record<string, number>): { totalPaise: number; error: string | null } {
  let total = 0;
  for (const [key, count] of Object.entries(counts)) {
    const value = Number(key);
    if (!(DENOMINATIONS as readonly number[]).includes(value)) return { totalPaise: 0, error: `There is no note or coin of ₹${key}.` };
    if (!Number.isInteger(count) || count < 0 || count > 100000) return { totalPaise: 0, error: `Check the number of ₹${key}.` };
    total += value * 100 * count;
  }
  return { totalPaise: total, error: null };
}

// ---- One person's cash book ----------------------------------------------------------

export type BookRow = CounterRow & { day: string };
export type BookDeposit = { day: string; amountPaise: number; /** Put in the bank after that day was counted. */ afterCount: boolean };

export type BookDay = {
  day: string;
  /** Cash still there from the days before. */
  beforePaise: number;
  takenPaise: number;
  givenBackPaise: number;
  bankedPaise: number;
  /** What the drawer should hold at the end of the day. */
  expectedPaise: number;
  /** Payments and refunds of the day, cash or not. */
  count: number;
  /** Money that is not cash. */
  otherPaise: number;
};

/**
 * The days a person has not closed, oldest first, and the cash they hold now. `last` is their
 * last closed day: its count is where the cash book goes on. `reopened`: days that were closed
 * before, which stay to be closed even when nothing is left on them.
 */
export function runCashBook(x: {
  last: { day: string; countedPaise: number } | null;
  rows: readonly BookRow[];
  deposits: readonly BookDeposit[];
  reopened?: readonly string[];
}): { open: BookDay[]; inHandPaise: number; steps: Array<{ day: string; balancePaise: number }> } {
  const after = x.last?.day ?? "";
  const rows = Map.groupBy(x.rows.filter((r) => r.day > after && isCounterMoney(r)), (r) => r.day);
  const banked = new Map<string, number>();
  let balance = x.last?.countedPaise ?? 0;
  for (const d of x.deposits) {
    if (x.last && d.day === x.last.day && d.afterCount) balance -= d.amountPaise;
    else if (d.day > after) banked.set(d.day, (banked.get(d.day) ?? 0) + d.amountPaise);
  }
  const steps = x.last ? [{ day: x.last.day, balancePaise: balance }] : [];
  const toClose = new Set([...rows.keys(), ...(x.reopened ?? []).filter((d) => d > after)]);
  const open: BookDay[] = [];
  for (const day of [...new Set([...toClose, ...banked.keys()])].sort()) {
    const list = rows.get(day) ?? [];
    const sum = summariseCounterDay(list);
    const cash = sum.modes.find((m) => m.mode === "cash");
    const beforePaise = balance;
    const bankedPaise = banked.get(day) ?? 0;
    balance += sum.expectedCashPaise - bankedPaise;
    steps.push({ day, balancePaise: balance });
    if (!toClose.has(day)) continue;
    open.push({
      day,
      beforePaise,
      takenPaise: cash?.collectedPaise ?? 0,
      givenBackPaise: cash?.refundedPaise ?? 0,
      bankedPaise,
      expectedPaise: balance,
      count: sum.paymentCount,
      otherPaise: sum.modes.reduce((n, m) => n + (m.mode === "cash" ? 0 : m.netPaise), 0),
    });
  }
  return { open, inHandPaise: balance, steps };
}

/** The most that could be put in the bank on `day`: never more than was there then or later. */
export function mostToBankPaise(steps: ReadonlyArray<{ day: string; balancePaise: number }>, day: string): number {
  const before = steps.filter((s) => s.day <= day).at(-1)?.balancePaise ?? 0;
  return Math.max(0, Math.min(before, ...steps.filter((s) => s.day > day).map((s) => s.balancePaise)));
}

/** "₹100 short", "₹50 extra"; null when the count matches. */
export function differenceText(rupeesOver: number): string | null {
  if (rupeesOver === 0) return null;
  return `${rupees(Math.abs(rupeesOver))} ${rupeesOver > 0 ? "extra" : "short"}`;
}

/** Why the count can't be saved; null when it can. */
export function countProblem(x: { shouldBePaise: number; countedPaise: number; reason: string }): string | null {
  const over = x.countedPaise - x.shouldBePaise;
  if (over !== 0 && x.reason.trim().length < 5) return `The cash is ${differenceText(over / 100)}. Write why.`;
  return null;
}

// ---- The list ------------------------------------------------------------------------

export const DAY_SHOW = ["open", "closed", "difference"] as const;
export type DayShow = (typeof DAY_SHOW)[number];
export const DAY_SHOW_LABEL: Record<DayShow, string> = { open: "Not closed", closed: "Closed", difference: "With a difference" };

export type DayFilter = { person: number | null; show: DayShow | null; from: string; to: string };

type Params = Record<string, string | string[] | undefined>;
const one = (sp: Params, name: string) => {
  const v = sp[name];
  return typeof v === "string" ? v.trim() : "";
};
function readDates(sp: Params): { from: string; to: string } {
  const [from, to] = ["from", "to"].map((n) => (isValidIsoDate(one(sp, n)) ? one(sp, n) : ""));
  return from && to && from > to ? { from: to, to: from } : { from, to };
}
const readId = (raw: string) => (/^[1-9]\d{0,9}$/.test(raw) ? Number(raw) : null);

export function readDayFilter(sp: Params): DayFilter {
  return { person: readId(one(sp, "person")), show: DAY_SHOW.find((x) => x === one(sp, "show")) ?? null, ...readDates(sp) };
}

export function filterQuery(f: Record<string, string | number | null>): string {
  const out = new URLSearchParams();
  for (const [k, v] of Object.entries(f)) if (v) out.set(k, String(v));
  return out.toString();
}

export type DayRow = {
  userId: number;
  name: string;
  day: string;
  status: "open" | "reopened" | "closed";
  count: number;
  before: number;
  taken: number;
  givenBack: number;
  banked: number;
  expected: number;
  counted: number | null;
  difference: number | null;
  reason: string | null;
  other: number;
  closedBy: string | null;
  /** UTC */
  closedAt: string | null;
};

export function filterDays(rows: readonly DayRow[], f: DayFilter): DayRow[] {
  return rows.filter(
    (r) =>
      (f.person === null || r.userId === f.person) &&
      (!f.from || r.day >= f.from) &&
      (!f.to || r.day <= f.to) &&
      (f.show === null || (f.show === "open" ? r.status !== "closed" : r.status === "closed" && (f.show === "closed" || r.difference !== 0))),
  );
}

export function dayStatusText(r: Pick<DayRow, "status" | "day">, today: string): string {
  if (r.status === "closed") return "Closed";
  if (r.status === "reopened") return "Opened again";
  return r.day === today ? "Today" : "Not closed";
}

export function daysSheet(p: { college: string; filter: DayFilter; today: string; list: readonly DayRow[] }): XlsxSheet {
  const { from, to } = p.filter;
  return {
    name: "Day Close",
    rows: [
      [p.college],
      [from && to ? `Cash days from ${formatIndiaDate(from)} to ${formatIndiaDate(to)}` : from ? `Cash days from ${formatIndiaDate(from)}` : to ? `Cash days up to ${formatIndiaDate(to)}` : "All cash days"],
      ["Day", "Person", "Entries", "Cash from before (₹)", "Cash taken (₹)", "Cash given back (₹)", "Put in the bank (₹)", "Cash there should be (₹)", "Counted (₹)", "Difference (₹)", "Why", "UPI, cheque and others (₹)", "Status", "Closed by", "Closed on"],
      ...p.list.map((r) => [
        formatIndiaDate(r.day),
        r.name,
        r.count,
        r.before,
        r.taken,
        r.givenBack,
        r.banked,
        r.expected,
        r.counted,
        r.difference,
        r.reason ?? "",
        r.other,
        dayStatusText(r, p.today),
        r.closedBy ?? "",
        r.closedAt ? formatIstDateTime(r.closedAt) : "",
      ]),
    ],
    bold: [0, 1],
    wrap: [2],
    widths: [12, 24, 9, 14, 14, 14, 14, 16, 14, 13, 34, 18, 14, 22, 22],
    freeze: { rows: 3, columns: 2 },
  };
}

// ---- Seen in the bank ------------------------------------------------------------------

export const BANK_SHOW = ["seen", "all"] as const;
export type BankFilter = { q: string; /** Null: those still to find. */ show: (typeof BANK_SHOW)[number] | null; mode: string; from: string; to: string };

export function readBankFilter(sp: Params): BankFilter {
  const mode = one(sp, "mode");
  return { q: one(sp, "q").slice(0, 100), show: BANK_SHOW.find((x) => x === one(sp, "show")) ?? null, mode: /^[a-z_]{1,30}$/.test(mode) ? mode : "", ...readDates(sp) };
}

// ---- Online settlement --------------------------------------------------------------

export type SettlementCsvRow = { reference: string; amountPaise: number; feePaise: number; taxPaise: number };

const REF_HEADERS = ["reference", "ref", "order_id", "order id", "payment_id", "payment id", "transaction_id", "transaction id", "utr"];

function toPaiseStrict(raw: string): number | null {
  const v = raw.replace(/[,₹\s]/g, "");
  if (v === "") return 0;
  if (!/^-?\d+(\.\d{1,2})?$/.test(v)) return null;
  return Math.round(Number(v) * 100);
}

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === "," || ch === "\t") {
      out.push(cur.trim());
      cur = "";
    } else cur += ch;
  }
  out.push(cur.trim());
  return out;
}

/**
 * Parses a gateway settlement report pasted as CSV (comma or tab separated). Needs a header row
 * with a reference column (reference / order_id / payment_id / transaction_id) and `amount`;
 * `fee` and `tax` are optional.
 */
export function parseSettlementCsv(text: string): { rows: SettlementCsvRow[]; errors: string[] } {
  const lines = text.split(/\r?\n/).filter((l) => l.trim() !== "");
  if (lines.length === 0) return { rows: [], errors: ["Paste the settlement lines, starting with a header row."] };
  const header = splitCsvLine(lines[0]).map((h) => h.toLowerCase());
  const refIdx = header.findIndex((h) => REF_HEADERS.includes(h));
  const amtIdx = header.findIndex((h) => h === "amount" || h === "gross" || h === "gross amount");
  const feeIdx = header.findIndex((h) => h === "fee" || h === "fees" || h === "charges");
  const taxIdx = header.findIndex((h) => h === "tax" || h === "gst");
  if (refIdx < 0 || amtIdx < 0) {
    return { rows: [], errors: ["The header row needs a reference column (reference, order_id or payment_id) and an amount column."] };
  }

  const rows: SettlementCsvRow[] = [];
  const errors: string[] = [];
  const seen = new Set<string>();
  lines.slice(1).forEach((line, i) => {
    const n = i + 2;
    const cells = splitCsvLine(line);
    const reference = (cells[refIdx] ?? "").trim();
    if (!reference) return errors.push(`Line ${n}: no reference.`);
    if (reference.length > 120) return errors.push(`Line ${n}: reference is too long.`);
    if (seen.has(reference)) return errors.push(`Line ${n}: ${reference} appears twice.`);
    const amount = toPaiseStrict(cells[amtIdx] ?? "");
    const fee = feeIdx >= 0 ? toPaiseStrict(cells[feeIdx] ?? "") : 0;
    const tax = taxIdx >= 0 ? toPaiseStrict(cells[taxIdx] ?? "") : 0;
    if (amount === null || amount <= 0) return errors.push(`Line ${n}: amount must be a positive number.`);
    if (fee === null || tax === null || fee < 0 || tax < 0) return errors.push(`Line ${n}: fee and tax must be numbers ≥ 0.`);
    seen.add(reference);
    rows.push({ reference, amountPaise: amount, feePaise: fee, taxPaise: tax });
  });
  if (rows.length === 0 && errors.length === 0) errors.push("No settlement lines found under the header.");
  return { rows, errors };
}

export type OnlinePaymentCandidate = {
  paymentId: number;
  refs: string[]; // gateway order ref, gateway payment ref
  amountPaise: number;
  alreadySettled: boolean;
};

export type LineMatch = {
  reference: string;
  paymentId: number | null;
  status: "matched" | "amount_mismatch" | "unmatched" | "duplicate";
};

/** Matches settlement lines to ERP online payments by either reference (case-insensitive). */
export function matchSettlementLines(
  rows: readonly SettlementCsvRow[],
  candidates: readonly OnlinePaymentCandidate[],
): LineMatch[] {
  const byRef = new Map<string, OnlinePaymentCandidate>();
  for (const c of candidates) for (const r of c.refs) if (r) byRef.set(r.toLowerCase(), c);
  const usedHere = new Set<number>();
  return rows.map((row) => {
    const c = byRef.get(row.reference.toLowerCase());
    if (!c) return { reference: row.reference, paymentId: null, status: "unmatched" };
    if (c.alreadySettled || usedHere.has(c.paymentId)) return { reference: row.reference, paymentId: null, status: "duplicate" };
    usedHere.add(c.paymentId);
    return {
      reference: row.reference,
      paymentId: c.paymentId,
      status: c.amountPaise === row.amountPaise ? "matched" : "amount_mismatch",
    };
  });
}

/** Totals of a settlement and whether it ties out to the bank credit. */
export function settlementTotals(rows: readonly SettlementCsvRow[], netEnteredPaise: number, matches: readonly LineMatch[]) {
  const grossPaise = rows.reduce((s, r) => s + r.amountPaise, 0);
  const feePaise = rows.reduce((s, r) => s + r.feePaise, 0);
  const taxPaise = rows.reduce((s, r) => s + r.taxPaise, 0);
  const computedNetPaise = grossPaise - feePaise - taxPaise;
  const matchedCount = matches.filter((m) => m.status === "matched").length;
  const differencePaise = netEnteredPaise - computedNetPaise;
  return {
    grossPaise,
    feePaise,
    taxPaise,
    computedNetPaise,
    differencePaise,
    matchedCount,
    reconciled: differencePaise === 0 && matchedCount === rows.length && rows.length > 0,
  };
}
