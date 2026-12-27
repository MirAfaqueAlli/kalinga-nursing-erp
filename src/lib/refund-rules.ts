/**
 * Pure rules for refunds: what may be given back, the steps asked, approved, paid, the list and
 * the paper. A refund gives back a payment, money paid beyond the bill, or the caution deposit,
 * or moves money to another year of the same student. Amounts are integer paise.
 */
import { numberLabel, yearLabel } from "./counter-rules";
import { formatIndiaDate, isValidIsoDate } from "./leave-rules";
import type { XlsxSheet } from "./xlsx-write";

export const REFUND_KINDS = ["payment", "excess", "caution_deposit", "credit_transfer"] as const;
export type RefundKind = (typeof REFUND_KINDS)[number];

export const REFUND_KIND_LABELS: Record<RefundKind, string> = {
  payment: "Fees",
  excess: "Paid too much",
  caution_deposit: "Caution deposit",
  credit_transfer: "Moved to another year",
};

/** Kinds paid out of (or moved from) a credit balance rather than one payment's refundable amount. */
export const CREDIT_KINDS: readonly RefundKind[] = ["excess", "caution_deposit", "credit_transfer"];

/** Internal payment mode for a credit transfer: not in the payment_mode master, so never offered at the counter. */
export const CREDIT_TRANSFER_MODE = "credit_transfer";

export function paymentModeLabel(code: string | null, masterLabel: string | null): string {
  if (masterLabel) return masterLabel;
  if (code === CREDIT_TRANSFER_MODE) return "Credit transfer (internal)";
  return code ? code.toUpperCase() : "Cash";
}

const OPEN_STATUSES = ["requested", "pending", "approved"];
const money = (paise: number) => `₹${(paise / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

/** Paid more than the bill: the amount the college owes the student. */
export function creditBalancePaise(netPayablePaise: number, totalPaidPaise: number): number {
  return Math.max(0, totalPaidPaise - netPayablePaise);
}

/** Promised already: every refund that is asked or approved but not paid. Any kind takes from the same money. */
export function openClaimsPaise(refunds: ReadonlyArray<{ status: string; amountPaise: number }>): number {
  return refunds.filter((r) => OPEN_STATUSES.includes(r.status)).reduce((s, r) => s + r.amountPaise, 0);
}

/**
 * Splits a credit refund across the invoice's payments, newest first, never past what is still
 * refundable on each payment (its amount less refunds already requested against it).
 * Returns null when the payments cannot cover the amount.
 */
export function pickPaymentsForCreditRefund(
  payments: ReadonlyArray<{ paymentId: number; paidOn: string; amountPaise: number; isReversal: boolean; committedPaise: number }>,
  amountPaise: number,
): Array<{ paymentId: number; amountPaise: number }> | null {
  if (amountPaise <= 0) return null;
  const candidates = payments
    .filter((p) => !p.isReversal && p.amountPaise > 0)
    .sort((a, b) => b.paidOn.localeCompare(a.paidOn) || b.paymentId - a.paymentId);
  const parts: Array<{ paymentId: number; amountPaise: number }> = [];
  let left = amountPaise;
  for (const p of candidates) {
    const room = p.amountPaise - p.committedPaise;
    if (room <= 0) continue;
    const take = Math.min(room, left);
    parts.push({ paymentId: p.paymentId, amountPaise: take });
    left -= take;
    if (left === 0) return parts;
  }
  return null;
}

export type DepositLine = {
  headId: number | null;
  headName: string | null;
  isRefundable: boolean;
  source: string | null;
  amountPaise: number;
};

/**
 * Caution deposit (and any other refundable head) still held on an invoice, per head:
 * what was charged under that head less what was already released (negative adjustment lines).
 */
export function cautionDepositHeld(lines: readonly DepositLine[]): Array<{
  headId: number;
  headName: string;
  chargedPaise: number;
  releasedPaise: number;
  heldPaise: number;
}> {
  const byHead = new Map<number, { headId: number; headName: string; chargedPaise: number; releasedPaise: number }>();
  for (const l of lines) {
    if (!l.isRefundable || !l.headId) continue;
    const cur = byHead.get(l.headId) ?? { headId: l.headId, headName: l.headName ?? `Head #${l.headId}`, chargedPaise: 0, releasedPaise: 0 };
    if (l.source === "adjustment" && l.amountPaise < 0) cur.releasedPaise += -l.amountPaise;
    else if ((l.source === "structure" || l.source === "extra_charge" || l.source === "adjustment") && l.amountPaise > 0) {
      cur.chargedPaise += l.amountPaise;
    }
    byHead.set(l.headId, cur);
  }
  return [...byHead.values()]
    .map((h) => ({ ...h, heldPaise: Math.max(0, h.chargedPaise - h.releasedPaise) }))
    .filter((h) => h.chargedPaise > 0);
}

/** Checks a request to refund or move credit. Returns an error message or null. */
export function validateCreditClaim(input: {
  kind: RefundKind;
  amountPaise: number;
  availableCreditPaise: number;
  target?: { sameStudent: boolean; sameEnrollment: boolean; duePaise: number } | null;
}): string | null {
  if (!Number.isInteger(input.amountPaise) || input.amountPaise <= 0) return "Enter an amount greater than zero.";
  if (input.availableCreditPaise <= 0) return "Nothing was paid too much on this bill.";
  if (input.amountPaise > input.availableCreditPaise) {
    return `Only ${money(input.availableCreditPaise)} was paid too much.`;
  }
  if (input.kind === "credit_transfer") {
    const t = input.target;
    if (!t) return "Choose the year the money goes to.";
    if (t.sameEnrollment) return "Choose another year.";
    if (!t.sameStudent) return "Money can only move between the years of the same student.";
    if (t.duePaise <= 0) return "Nothing is left to pay for that year.";
    if (input.amountPaise > t.duePaise) return `Only ${money(t.duePaise)} is left to pay for that year.`;
  }
  return null;
}

// ---- What a refund does to the bill --------------------------------------------------

/** How a bill stands: what it asks for, what came in, and what other refunds still take out. */
export type BillNow = { netPaise: number; paidPaise: number; otherOpenPaise: number };

/**
 * What goes to the student when the deposit is given back. It first pays what is left on the
 * bill, unless the student left and nothing more is to be paid. Never more than was paid.
 */
export function depositOutPaise(bill: BillNow, heldPaise: number, studentLeft: boolean): number {
  const kept = Math.max(0, bill.paidPaise - bill.otherOpenPaise);
  if (studentLeft) return Math.min(heldPaise, kept);
  const before = Math.max(0, kept - bill.netPaise);
  return Math.min(heldPaise, Math.max(0, kept - Math.max(0, bill.netPaise - heldPaise)) - before);
}

/** After the refund: what is still to pay, and what is taken off the bill because the student left. */
export function afterRefundPaise(
  bill: BillNow,
  r: { kind: RefundKind; amountPaise: number; depositPaise: number; studentLeft: boolean },
): { leftPaise: number; closedPaise: number } {
  const net = Math.max(0, bill.netPaise - (r.kind === "caution_deposit" ? r.depositPaise : 0));
  const rest = Math.max(0, net - (bill.paidPaise - bill.otherOpenPaise - r.amountPaise));
  return r.studentLeft ? { leftPaise: 0, closedPaise: rest } : { leftPaise: rest, closedPaise: 0 };
}

// ---- The steps -----------------------------------------------------------------------

export const REFUND_STATUS = ["asked", "approved", "paid", "refused", "withdrawn"] as const;
export type RefundStatus = (typeof REFUND_STATUS)[number];
export const REFUND_STATUS_LABEL: Record<RefundStatus, string> = {
  asked: "Waiting for approval",
  approved: "To be paid",
  paid: "Paid",
  refused: "Refused",
  withdrawn: "Taken back",
};

/** What stands in the status column: some refunds end without money leaving the college. */
export function refundStatusText(r: { status: RefundStatus; kind: RefundKind; amount: number }): string {
  if (r.status !== "paid") return REFUND_STATUS_LABEL[r.status];
  if (r.kind === "credit_transfer") return "Moved";
  return r.amount > 0 ? "Paid" : "Taken for the bill";
}

export type RefundRights = { asks: boolean; approves: boolean; pays: boolean };

/** What this person can do with a refund now. `why`: why they can't approve it. */
export function refundSteps(
  r: { status: RefundStatus; askedBy: number | null },
  who: RefundRights & { userId: number },
): { approve: boolean; refuse: boolean; pay: boolean; takeBack: boolean; why: string | null } {
  const own = r.askedBy === who.userId;
  const asked = r.status === "asked";
  return {
    approve: asked && who.approves && !own,
    // Nobody approves their own; sending an approved one back is safe for anybody who approves.
    refuse: who.approves && ((asked && !own) || r.status === "approved"),
    pay: r.status === "approved" && who.pays,
    takeBack: asked && own,
    why: asked && own && who.approves ? "You asked for this refund, so somebody else has to approve it." : null,
  };
}

/** How the money was handed over, as typed. */
export function readPayout(input: { mode: string; number: string }, modes: readonly string[]): { error: string } | { mode: string; number: string | null } {
  if (!modes.includes(input.mode)) return { error: "Choose how it is paid." };
  const label = numberLabel(input.mode);
  const number = input.number.trim();
  if (!label) return { mode: input.mode, number: null };
  if (!number) return { error: `Enter the ${label.startsWith("UPI") ? label : label.charAt(0).toLowerCase() + label.slice(1)}.` };
  if (number.length > 60) return { error: "The number is too long." };
  return { mode: input.mode, number };
}

/** "RF-00012" */
export const refundNo = (requestId: number) => `RF-${String(requestId).padStart(5, "0")}`;

// ---- The list ------------------------------------------------------------------------

export type RefundFilter = { q: string; status: RefundStatus | null; kind: RefundKind | null; from: string; to: string };

export function readRefundFilter(sp: Record<string, string | string[] | undefined>): RefundFilter {
  const text = (name: string) => {
    const v = sp[name];
    return typeof v === "string" ? v.trim() : "";
  };
  const pick = <T extends string>(list: readonly T[], v: string) => list.find((x) => x === v) ?? null;
  const date = (name: string) => (isValidIsoDate(text(name)) ? text(name) : "");
  let [from, to] = [date("from"), date("to")];
  if (from && to && from > to) [from, to] = [to, from];
  return { q: text("q").slice(0, 100), status: pick(REFUND_STATUS, text("status")), kind: pick(REFUND_KINDS, text("kind")), from, to };
}

export function refundQuery(f: RefundFilter): string {
  const out = new URLSearchParams();
  for (const [k, v] of Object.entries(f)) if (v) out.set(k, v);
  return out.toString();
}

export type RefundRow = {
  requestId: number;
  enrollmentId: number;
  name: string;
  admissionNo: string;
  rollNo: string | null;
  programmeName: string;
  yearNo: number;
  kind: RefundKind;
  amount: number;
  reason: string;
  studentLeft: boolean;
  status: RefundStatus;
  askedOn: string;
  askedBy: string | null;
  decidedOn: string | null;
  decidedBy: string | null;
  decisionNote: string | null;
  paidOn: string | null;
  paidBy: string | null;
  mode: string | null;
  number: string | null;
};

export function refundsSheet(p: { college: string; filter: RefundFilter; list: readonly RefundRow[] }): XlsxSheet {
  const { from, to } = p.filter;
  const day = (iso: string | null) => (iso ? formatIndiaDate(iso) : "");
  return {
    name: "Refunds",
    rows: [
      [p.college],
      [from && to ? `Refunds asked from ${day(from)} to ${day(to)}` : from ? `Refunds asked from ${day(from)}` : to ? `Refunds asked up to ${day(to)}` : "All refunds"],
      ["Refund no.", "Student", "Roll no.", "Admission no.", "Course", "Year", "Amount (₹)", "What for", "Reason", "Status", "Asked on", "Asked by", "Decided on", "Decided by", "Note", "Paid on", "Paid by", "How", "Number"],
      ...p.list.map((r) => {
        const refused = r.status === "refused" || r.status === "withdrawn";
        return [
          refundNo(r.requestId),
          r.name,
          r.rollNo ?? "",
          r.admissionNo,
          r.programmeName,
          yearLabel(r.yearNo),
          r.amount,
          REFUND_KIND_LABELS[r.kind],
          r.reason,
          refundStatusText(r),
          day(r.askedOn),
          r.askedBy ?? "",
          day(r.decidedOn),
          r.decidedBy ?? "",
          r.decisionNote ?? "",
          refused ? "" : day(r.paidOn),
          r.paidBy ?? "",
          r.mode ?? "",
          r.number ?? "",
        ];
      }),
    ],
    bold: [0, 1],
    wrap: [2],
    widths: [12, 28, 12, 16, 18, 10, 12, 20, 36, 20, 12, 18, 12, 18, 30, 12, 18, 14, 22],
    freeze: { rows: 3, columns: 2 },
  };
}
