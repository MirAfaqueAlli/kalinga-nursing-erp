/** Taking fees at the counter: what may be typed, and how students are found (pure). */
import { formatIndiaDate, isValidIsoDate } from "./leave-rules";
import { ordinalYear } from "./batch-rules";
import { hasNoBill, type FeeRow } from "./fees-overview-rules";

/** One instalment a payment went to, as kept with the payment. */
export type PaymentPart = {
  no: number;
  due: string;
  amount: number;
  left: number;
  /** The extra charge it is, instead of a part of the year's fees. */
  name?: string;
};
export const partName = (p: { no: number; name?: string | null }) => p.name ?? `Instalment ${p.no}`;

const NUMBER_LABEL: Record<string, string> = {
  upi: "UPI number (UTR)",
  neft: "Bank transfer number (UTR)",
  cheque: "Cheque number",
  dd: "Draft number",
  card: "Card slip number",
};
/** What the number of this way of paying is called; null for cash. */
export const numberLabel = (mode: string): string | null => (mode === "cash" ? null : (NUMBER_LABEL[mode] ?? "Payment number"));
/** Paper from a bank: also has the bank's name and a date. */
export const isBankPaper = (mode: string) => mode === "cheque" || mode === "dd";

/** A cheque or draft can be given to the bank for three months. */
export function threeMonthsBefore(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  const last = new Date(Date.UTC(y, m - 3, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 4, Math.min(d, last))).toISOString().slice(0, 10);
}

export type CounterInput = {
  amount: string;
  mode: string;
  number: string;
  bank: string;
  chequeDate: string;
  paidOn: string;
  note: string;
  removeFine: boolean;
  fineReason: string;
};
export type CounterPayment = {
  amount: number;
  mode: string;
  number: string | null;
  bank: string | null;
  chequeDate: string | null;
  paidOn: string;
  note: string | null;
  removeFine: boolean;
  fineReason: string | null;
};

/** Checks what was typed at the counter. `earliest`: no payment of this bill can be older. */
export function readCounterPayment(
  input: CounterInput,
  by: { modes: readonly string[]; today: string; earliest: string },
): { error: string } | { value: CounterPayment } {
  const raw = input.amount.replace(/[,\s₹]/g, "");
  if (!/^\d{1,8}(\.\d{1,2})?$/.test(raw) || Number(raw) <= 0) return { error: "Enter the amount in rupees, for example 3500." };
  if (!by.modes.includes(input.mode)) return { error: "Choose how it was paid." };
  const number = input.number.trim();
  const label = numberLabel(input.mode);
  if (label && !number) return { error: `Enter the ${label.charAt(0).toLowerCase() === "u" ? label : label.charAt(0).toLowerCase() + label.slice(1)}.` };
  if (number.length > 60) return { error: "The number is too long." };
  if (!isValidIsoDate(input.paidOn)) return { error: "Choose the date of the payment." };
  if (input.paidOn > by.today) return { error: "The date of the payment can't be after today." };
  if (input.paidOn < by.earliest) return { error: `The date can't be before ${formatIndiaDate(by.earliest)}, when these fees began.` };
  const paper = isBankPaper(input.mode);
  const what = input.mode === "dd" ? "draft" : "cheque";
  if (paper) {
    if (!input.bank.trim()) return { error: `Enter the bank of the ${what}.` };
    if (!isValidIsoDate(input.chequeDate)) return { error: `Choose the date written on the ${what}.` };
    if (input.chequeDate > input.paidOn) return { error: `This ${what} has a later date. Take the payment on or after ${formatIndiaDate(input.chequeDate)}.` };
    if (input.chequeDate < threeMonthsBefore(input.paidOn)) return { error: `This ${what} is more than 3 months old, so the bank will not take it.` };
  }
  if (input.removeFine && input.fineReason.trim().length < 3) return { error: "Write why the late fine is removed." };
  return {
    value: {
      amount: Number(raw),
      mode: input.mode,
      number: label ? number : null,
      bank: paper ? input.bank.trim().slice(0, 120) : null,
      chequeDate: paper ? input.chequeDate : null,
      paidOn: input.paidOn,
      note: input.note.trim().slice(0, 255) || null,
      removeFine: input.removeFine,
      fineReason: input.removeFine ? input.fineReason.trim().slice(0, 255) : null,
    },
  };
}

export type CounterStudent = {
  studentId: number;
  /** The year that opens first: the oldest one with money still to pay, else the current one. */
  enrollmentId: number;
  name: string;
  admissionNo: string;
  rollNo: string | null;
  programmeName: string;
  batchName: string;
  yearNo: number;
  current: boolean;
  due: number;
  overdue: number;
  noBill: boolean;
};

/** One line per student, their years added up. */
export function groupByStudent(rows: readonly FeeRow[]): CounterStudent[] {
  const years = new Map<number, FeeRow[]>();
  for (const r of rows) {
    const list = years.get(r.studentId);
    if (list) list.push(r);
    else years.set(r.studentId, [r]);
  }
  const sum = (list: FeeRow[], pick: (r: FeeRow) => number) => list.reduce((n, r) => n + Math.round(pick(r) * 100), 0) / 100;
  return [...years.values()].map((list) => {
    const shown = list.find((r) => r.current) ?? [...list].sort((a, b) => b.yearNo - a.yearNo)[0];
    const owed = list.filter((r) => r.totalDue > 0).sort((a, b) => a.yearNo - b.yearNo || a.enrollmentId - b.enrollmentId);
    return {
      studentId: shown.studentId,
      enrollmentId: (owed[0] ?? shown).enrollmentId,
      name: shown.name,
      admissionNo: shown.admissionNo,
      rollNo: shown.rollNo,
      programmeName: shown.programmeName,
      batchName: shown.batchName,
      yearNo: shown.yearNo,
      current: shown.current,
      due: sum(list, (r) => r.totalDue),
      overdue: sum(list, (r) => r.overdue),
      noBill: list.some(hasNoBill),
    };
  });
}

/** "2nd Year". */
export const yearLabel = (n: number) => ordinalYear(n).replace("year", "Year");

export type CounterInstallment = {
  no: number;
  /** The extra charge it is for. */
  name?: string | null;
  due: string;
  amount: number;
  paid: number;
  left: number;
  overdue: boolean;
  /** Late fine up to today that is not in `amount` yet. */
  fineToAdd: number;
  /** Late fine inside `left`, still unpaid. */
  fineInside: number;
};

/** The amounts behind "This instalment" and "Everything". The oldest unpaid instalment is always paid first. */
export function quickAmounts(list: readonly CounterInstallment[], removeFine: boolean): { next: { no: number; amount: number } | null; all: number } {
  const p = (n: number) => Math.round(n * 100);
  const open = list
    .map((i) => ({ no: i.no, paise: Math.max(0, p(i.left) + (removeFine ? -p(i.fineInside) : p(i.fineToAdd))) }))
    .filter((i) => i.paise > 0);
  return {
    next: open[0] ? { no: open[0].no, amount: open[0].paise / 100 } : null,
    all: open.reduce((n, i) => n + i.paise, 0) / 100,
  };
}

/** "10:23 PM" from "2026-12-24 22:23:10". */
export function clock(dateTime: string): string {
  const [h, m] = dateTime.slice(11, 16).split(":").map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return "";
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

/** The lines of a receipt: the instalments the money went to, or just the year when that was not kept. */
export function receiptLines(r: {
  amount: number;
  parts: PaymentPart[] | null;
  student: { yearNo: number; ayLabel: string };
}): Array<{ text: string; amount: number }> {
  const fees = `${yearLabel(r.student.yearNo)} fees, ${r.student.ayLabel}`;
  if (!r.parts?.length) return [{ text: fees, amount: r.amount }];
  return r.parts.map((p) => ({
    text: `${p.name ?? `${fees}, instalment ${p.no}`}${p.left > 0 ? " (part)" : ""}, last date ${formatIndiaDate(p.due)}`,
    amount: p.amount,
  }));
}
