/**
 * How the students of the college stand with their fees (pure). One row is one year of
 * study of one student: the current one, and any earlier one that was billed.
 */
import { paiseToRupees, toPaise } from "./fee-calc";

export type FeeRow = {
  enrollmentId: number;
  studentId: number;
  name: string;
  admissionNo: string;
  rollNo: string | null;
  programmeId: number;
  programmeName: string;
  batchId: number;
  batchName: string;
  ayId: number;
  ayLabel: string;
  yearNo: number;
  isHosteller: boolean;
  /** False for an earlier year, and for a student who left. */
  current: boolean;
  /** False until the fees of this year were given to the student. */
  hasFeePlan: boolean;
  invoiceNo: string | null;
  netTotal: number;
  totalPaid: number;
  totalDue: number;
  overdue: number;
  /** The last date of the oldest instalment not paid yet. */
  nextDate: string | null;
};

export const FEE_SHOW = ["due", "overdue", "nobill"] as const;
export type FeeShow = (typeof FEE_SHOW)[number];
export const FEE_SHOW_LABEL: Record<FeeShow, string> = {
  due: "Still to pay",
  overdue: "Overdue",
  nobill: "No bill yet",
};
export const isFeeShow = (x: unknown): x is FeeShow => FEE_SHOW.includes(x as FeeShow);

/** Nobody gave this student the fees of the current year yet. That is not the same as having paid. */
export const hasNoBill = (r: Pick<FeeRow, "current" | "hasFeePlan">) => r.current && !r.hasFeePlan;

/** The rows a list shows: without a choice every current student, and earlier years with money still to pay. */
export function filterFeeRows(rows: readonly FeeRow[], by: { batchId?: number | null; show?: FeeShow | null; q?: string }): FeeRow[] {
  const q = (by.q ?? "").trim().toLowerCase();
  // The roll number moves to the new year, so a student found once is found with all their years.
  const found = q
    ? new Set(
        rows
          .filter((r) => [r.name, r.admissionNo, r.rollNo ?? ""].some((x) => x.toLowerCase().includes(q)))
          .map((r) => r.studentId),
      )
    : null;
  return rows.filter((r) => {
    if (by.batchId && r.batchId !== by.batchId) return false;
    if (found && !found.has(r.studentId)) return false;
    if (by.show === "due") return r.totalDue > 0;
    if (by.show === "overdue") return r.overdue > 0;
    if (by.show === "nobill") return hasNoBill(r);
    return r.current || r.totalDue > 0;
  });
}

export type FeeBatch = {
  batchId: number;
  name: string;
  programmeName: string;
  /** Students studying in it now. */
  students: number;
  total: number;
  paid: number;
  due: number;
  overdue: number;
  noBill: number;
};

/** The money of each batch, all its years together. Batches nobody studies in stay only while money is owed. */
export function summarizeFeeBatches(rows: readonly FeeRow[]): FeeBatch[] {
  const sums = new Map<number, FeeBatch & { p: [number, number, number, number] }>();
  for (const r of rows) {
    let b = sums.get(r.batchId);
    if (!b) {
      b = { batchId: r.batchId, name: r.batchName, programmeName: r.programmeName, students: 0, total: 0, paid: 0, due: 0, overdue: 0, noBill: 0, p: [0, 0, 0, 0] };
      sums.set(r.batchId, b);
    }
    if (r.current) b.students += 1;
    if (hasNoBill(r)) b.noBill += 1;
    b.p[0] += toPaise(r.netTotal);
    b.p[1] += toPaise(r.totalPaid);
    b.p[2] += toPaise(r.totalDue);
    b.p[3] += toPaise(r.overdue);
  }
  return [...sums.values()]
    .filter((b) => b.students > 0 || b.p[2] > 0)
    .map(({ p, ...b }) => ({
      ...b,
      total: paiseToRupees(p[0]),
      paid: paiseToRupees(p[1]),
      due: paiseToRupees(p[2]),
      overdue: paiseToRupees(p[3]),
    }))
    .sort((x, y) => x.programmeName.localeCompare(y.programmeName) || x.name.localeCompare(y.name));
}

export type YearWithoutFees = { programmeId: number; programmeName: string; ayId: number; ayLabel: string; yearNo: number; students: number };

/** Courses and years that have students now, but no fee amounts for that session. */
export function yearsWithoutFees(
  rows: readonly FeeRow[],
  set: ReadonlyArray<{ programmeId: number; ayId: number; yearNo: number }>,
): YearWithoutFees[] {
  const key = (x: { programmeId: number; ayId: number; yearNo: number }) => `${x.programmeId}:${x.ayId}:${x.yearNo}`;
  const done = new Set(set.map(key));
  const out = new Map<string, YearWithoutFees>();
  for (const r of rows) {
    if (!r.current || done.has(key(r))) continue;
    const y = out.get(key(r)) ?? { programmeId: r.programmeId, programmeName: r.programmeName, ayId: r.ayId, ayLabel: r.ayLabel, yearNo: r.yearNo, students: 0 };
    y.students += 1;
    out.set(key(r), y);
  }
  return [...out.values()].sort(
    (a, b) => a.programmeName.localeCompare(b.programmeName) || a.yearNo - b.yearNo || a.ayLabel.localeCompare(b.ayLabel),
  );
}

/** "₹34,000", with paise only when there are any. */
export function rupees(amount: number): string {
  const whole = Math.round(amount * 100) % 100 === 0;
  return `₹${amount.toLocaleString("en-IN", { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 })}`;
}

/** "3,500", "₹3500.50" → 3500.5; null when it is not an amount. */
export function readRupees(text: string): number | null {
  const raw = text.replace(/[,\s₹]/g, "");
  return /^\d{1,8}(\.\d{1,2})?$/.test(raw) && Number(raw) > 0 ? Number(raw) : null;
}
