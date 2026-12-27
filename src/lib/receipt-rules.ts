/** Receipts: finding them, and which may be cancelled by whom (pure). */
import { numberLabel, yearLabel, type PaymentPart } from "./counter-rules";
import { formatIndiaDate, isValidIsoDate } from "./leave-rules";
import type { XlsxSheet } from "./xlsx-write";

/** Kept as the `gateway_status` of the row that takes the money off again. */
export const VOID_KINDS = ["receipt_cancelled", "cheque_returned"] as const;
export type VoidKind = (typeof VOID_KINDS)[number];
export const VOID_LABEL: Record<VoidKind, string> = { receipt_cancelled: "Cancelled", cheque_returned: "Cheque returned" };
export const isVoidKind = (x: string | null | undefined): x is VoidKind => (VOID_KINDS as readonly (string | null | undefined)[]).includes(x);

/**
 * Leaves out receipts cancelled before their day was closed, with the row that took them off:
 * that money was never there. Everything else stays.
 */
export function withoutCancelled<T extends { paymentId: number; reversedPaymentId: number | null; gatewayStatus: string | null }>(rows: readonly T[]): T[] {
  const here = new Set(rows.map((r) => r.paymentId));
  const gone = new Set<number>();
  for (const r of rows) {
    if (r.gatewayStatus !== "receipt_cancelled" || r.reversedPaymentId === null || !here.has(r.reversedPaymentId)) continue;
    gone.add(r.paymentId);
    gone.add(r.reversedPaymentId);
  }
  return rows.filter((r) => !gone.has(r.paymentId));
}

/** Money that never went over the counter, so there is nothing to cancel. */
export const isInternal = (p: { mode: string | null; gatewayStatus: string | null }) =>
  p.mode === "credit_transfer" || p.gatewayStatus === "credit_transfer" || p.gatewayStatus === "paid_online";

/** Why this person can't cancel this receipt; null when they can. */
export function cancelRefusal(x: {
  userId: number;
  /** May take fees. */
  collects: boolean;
  /** May approve money going back. */
  approves: boolean;
  takenBy: number | null;
  /** The day it was typed. */
  enteredOn: string;
  today: string;
  /** The day it was typed was counted and closed by whoever took it. */
  dayClosed: boolean;
}): string | null {
  if (x.takenBy === x.userId) {
    if (!x.collects && !x.approves) return "You can't cancel receipts.";
    if (x.enteredOn !== x.today) return "You took this payment on an earlier day, so somebody else has to cancel it.";
    if (x.dayClosed) return "You already closed this day, so somebody else has to cancel it.";
    return null;
  }
  return x.approves ? null : "Only the person who took this payment, or somebody who approves refunds, can cancel it.";
}

/** Why the date a cheque came back can't be right; null when it can. */
export function returnDateProblem(on: string, x: { paidOn: string; today: string }): string | null {
  if (!isValidIsoDate(on)) return "Choose the date the cheque came back.";
  if (on > x.today) return "The date can't be after today.";
  if (on < x.paidOn) return `The cheque was taken on ${formatIndiaDate(x.paidOn)}, so it can't come back before that.`;
  return null;
}

// ---- The list ----------------------------------------------------------------------

export const RECEIPT_SHOW = ["valid", "cancelled", "returned", "back"] as const;
export type ReceiptShow = (typeof RECEIPT_SHOW)[number];
export const RECEIPT_SHOW_LABEL: Record<ReceiptShow, string> = {
  valid: "Valid",
  cancelled: "Cancelled",
  returned: "Cheque returned",
  back: "Money given back",
};

export type ReceiptFilter = { q: string; from: string; to: string; mode: string; by: number | null; show: ReceiptShow | null };

export function readReceiptFilter(sp: Record<string, string | string[] | undefined>): ReceiptFilter {
  const text = (name: string) => {
    const v = sp[name];
    return typeof v === "string" ? v.trim() : "";
  };
  const date = (name: string) => (isValidIsoDate(text(name)) ? text(name) : "");
  const by = Number(text("by"));
  const show = text("show");
  let [from, to] = [date("from"), date("to")];
  if (from && to && from > to) [from, to] = [to, from];
  return {
    q: text("q").slice(0, 100),
    from,
    to,
    mode: /^[a-z0-9_]{1,30}$/.test(text("mode")) ? text("mode") : "",
    by: Number.isSafeInteger(by) && by > 0 ? by : null,
    show: (RECEIPT_SHOW as readonly string[]).includes(show) ? (show as ReceiptShow) : null,
  };
}

export function receiptQuery(f: ReceiptFilter): string {
  const out = new URLSearchParams();
  for (const [k, v] of Object.entries(f)) if (v) out.set(k, String(v));
  return out.toString();
}

export type ReceiptRow = {
  receiptId: number;
  receiptNo: string;
  paidOn: string;
  /** The day it was typed. */
  enteredOn: string;
  enrollmentId: number;
  name: string;
  admissionNo: string;
  rollNo: string | null;
  programmeName: string;
  yearNo: number;
  amount: number;
  mode: string;
  modeLabel: string;
  number: string | null;
  takenBy: string | null;
  voided: VoidKind | null;
  reason: string | null;
  givenBack: number;
};

/** "Cheque returned", "₹500 given back"… or null for a receipt that simply counts. */
export function receiptMark(r: Pick<ReceiptRow, "voided" | "givenBack" | "amount">): { text: string; tone: "red" | "amber" } | null {
  if (r.voided) return { text: VOID_LABEL[r.voided], tone: "red" };
  if (r.givenBack <= 0) return null;
  return { text: r.givenBack >= r.amount ? "Given back" : "Part given back", tone: "amber" };
}

export function periodText(f: Pick<ReceiptFilter, "from" | "to">): string {
  if (f.from && f.from === f.to) return `Receipts of ${formatIndiaDate(f.from)}`;
  if (f.from && f.to) return `Receipts from ${formatIndiaDate(f.from)} to ${formatIndiaDate(f.to)}`;
  if (f.from) return `Receipts from ${formatIndiaDate(f.from)}`;
  if (f.to) return `Receipts up to ${formatIndiaDate(f.to)}`;
  return "All receipts";
}

export function receiptsSheet(p: { college: string; filter: ReceiptFilter; list: readonly ReceiptRow[] }): XlsxSheet {
  return {
    name: "Receipts",
    rows: [
      [p.college],
      [periodText(p.filter)],
      ["Receipt no.", "Date", "Student", "Roll no.", "Admission no.", "Course", "Year", "Amount (₹)", "Paid by", "Number", "Taken by", "Entered on", "Status", "Given back (₹)", "Reason"],
      ...p.list.map((r) => [
        r.receiptNo,
        formatIndiaDate(r.paidOn.slice(0, 10)),
        r.name,
        r.rollNo ?? "",
        r.admissionNo,
        r.programmeName,
        yearLabel(r.yearNo),
        r.amount,
        r.modeLabel,
        r.number ?? "",
        r.takenBy ?? "",
        formatIndiaDate(r.enteredOn),
        receiptMark(r)?.text ?? "Valid",
        r.givenBack || null,
        r.reason ?? "",
      ]),
    ],
    bold: [0, 1],
    wrap: [2],
    widths: [20, 12, 28, 12, 16, 18, 10, 12, 16, 22, 20, 12, 16, 12, 40],
    freeze: { rows: 3, columns: 1 },
  };
}

// ---- One receipt -------------------------------------------------------------------

/** What stands on a receipt between the heading and the amounts, the same on the page and in the PDF. */
export function receiptFacts(r: {
  receiptNo: string;
  paidOn: string;
  enteredOn: string;
  time: string;
  student: { name: string; admissionNo: string; rollNo: string | null; programmeName: string; yearNo: number; ayLabel: string };
  invoice: { invoiceNo: string };
  modeCode: string;
  modeLabel: string;
  transactionRef: string | null;
  bankName: string | null;
  chequeDate: string | null;
}): Array<[label: string, value: string]> {
  const day = r.paidOn.slice(0, 10);
  const late = r.enteredOn !== day;
  const number = [r.transactionRef, r.bankName, r.chequeDate && `dated ${formatIndiaDate(r.chequeDate)}`].filter(Boolean).join(", ");
  return [
    ["Receipt no.", r.receiptNo],
    ["Date", `${formatIndiaDate(day)}${!late && r.time ? `, ${r.time}` : ""}`],
    ...(late ? ([["Entered on", formatIndiaDate(r.enteredOn)]] as Array<[string, string]>) : []),
    ["Student", r.student.name],
    ["Admission no.", r.student.admissionNo],
    ...(r.student.rollNo ? ([["Roll no.", r.student.rollNo]] as Array<[string, string]>) : []),
    ["Course", `${r.student.programmeName}, ${yearLabel(r.student.yearNo)}, ${r.student.ayLabel}`],
    ["Bill no.", r.invoice.invoiceNo],
    ["Paid by", r.modeLabel],
    ...(r.transactionRef ? ([[numberLabel(r.modeCode) ?? "Payment number", number]] as Array<[string, string]>) : []),
  ];
}

export type { PaymentPart };
