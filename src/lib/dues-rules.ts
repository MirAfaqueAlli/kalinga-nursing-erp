/** Who still has to pay, each student once (pure). */
import { yearLabel } from "./counter-rules";
import { paiseToRupees, toPaise } from "./fee-calc";
import type { FeeRow } from "./fees-overview-rules";
import { formatIndiaDate } from "./leave-rules";
import { daysBetween } from "./reminder-rules";
import type { XlsxSheet } from "./xlsx-write";

export type DuesPhone = { who: string; phone: string };

export type DuesStudent = {
  studentId: number;
  name: string;
  admissionNo: string;
  numberText: string;
  programmeId: number;
  programmeName: string;
  yearNo: number;
  batchId: number;
  batchName: string;
  /** Studies here now. */
  current: boolean;
  /** The oldest year with money to pay; the counter opens it first. */
  payEnrollmentId: number;
  totalDue: number;
  overdue: number;
  /** Days since the last date of the oldest thing not paid. */
  lateDays: number;
  remindedOn: string | null;
  /** Fewer than 3 days ago. */
  remindedLately: boolean;
  promisedOn: string | null;
  hasEmail: boolean;
  phones: DuesPhone[];
};

export type DuesExtra = Pick<DuesStudent, "remindedOn" | "remindedLately" | "promisedOn" | "hasEmail" | "phones">;

/** One row per student with something to pay, the longest overdue first. */
export function groupDues(rows: readonly FeeRow[], today: string, extra: ReadonlyMap<number, DuesExtra>): DuesStudent[] {
  const of = new Map<number, FeeRow[]>();
  for (const r of rows) of.set(r.studentId, [...(of.get(r.studentId) ?? []), r]);
  const out: DuesStudent[] = [];
  for (const [studentId, all] of of) {
    const owed = all.filter((r) => r.totalDue > 0).sort((a, b) => a.yearNo - b.yearNo || a.enrollmentId - b.enrollmentId);
    if (owed.length === 0) continue;
    const now = all.find((r) => r.current) ?? [...all].sort((a, b) => b.yearNo - a.yearNo || b.enrollmentId - a.enrollmentId)[0];
    const oldest = owed.filter((r) => r.overdue > 0 && r.nextDate).map((r) => r.nextDate!).sort()[0];
    const sum = (pick: (r: FeeRow) => number) => paiseToRupees(owed.reduce((n, r) => n + toPaise(pick(r)), 0));
    out.push({
      studentId,
      name: now.name,
      admissionNo: now.admissionNo,
      numberText: now.rollNo ?? now.admissionNo,
      programmeId: now.programmeId,
      programmeName: now.programmeName,
      yearNo: now.yearNo,
      batchId: now.batchId,
      batchName: now.batchName,
      current: now.current,
      payEnrollmentId: owed[0].enrollmentId,
      totalDue: sum((r) => r.totalDue),
      overdue: sum((r) => r.overdue),
      lateDays: oldest ? Math.max(0, daysBetween(oldest, today)) : 0,
      ...(extra.get(studentId) ?? { remindedOn: null, remindedLately: false, promisedOn: null, hasEmail: false, phones: [] }),
    });
  }
  return out.sort((a, b) => b.lateDays - a.lateDays || b.overdue - a.overdue || a.name.localeCompare(b.name));
}

export const DUES_SHOW = ["overdue", "promise", "nocontact"] as const;
export type DuesShow = (typeof DUES_SHOW)[number];
export const DUES_SHOW_LABEL: Record<DuesShow, string> = {
  overdue: "Overdue",
  promise: "Promised date passed",
  nocontact: "No phone or no email",
};
export const isDuesShow = (x: unknown): x is DuesShow => DUES_SHOW.includes(x as DuesShow);

export const promisePassed = (x: Pick<DuesStudent, "promisedOn">, today: string) => x.promisedOn !== null && x.promisedOn < today;

export type DuesFilter = { q?: string; show?: DuesShow | null; programmeId?: number | null; yearNo?: number | null; batchId?: number | null };

export function filterDues(list: readonly DuesStudent[], by: DuesFilter, today: string): DuesStudent[] {
  const q = (by.q ?? "").trim().toLowerCase();
  return list.filter((x) => {
    if (by.programmeId && x.programmeId !== by.programmeId) return false;
    if (by.yearNo && x.yearNo !== by.yearNo) return false;
    if (by.batchId && x.batchId !== by.batchId) return false;
    if (q && ![x.name, x.admissionNo, x.numberText].some((t) => t.toLowerCase().includes(q))) return false;
    if (by.show === "overdue") return x.overdue > 0;
    if (by.show === "promise") return promisePassed(x, today);
    if (by.show === "nocontact") return !x.hasEmail || x.phones.length === 0;
    return true;
  });
}

/** The filter of a page address; what isn't in the list counts as not chosen. */
export function readDuesFilter(sp: Record<string, unknown>, list: readonly DuesStudent[]) {
  const pick = (name: string, has: (x: DuesStudent) => number) => {
    const n = Number(sp[name]);
    return list.some((x) => has(x) === n) ? n : null;
  };
  return {
    q: typeof sp.q === "string" ? sp.q.trim().slice(0, 100) : "",
    show: isDuesShow(sp.show) ? sp.show : null,
    programmeId: pick("programmeId", (x) => x.programmeId),
    yearNo: pick("yearNo", (x) => x.yearNo),
    batchId: pick("batchId", (x) => x.batchId),
  };
}

export function duesQuery(f: ReturnType<typeof readDuesFilter>): string {
  return new URLSearchParams(Object.entries(f).flatMap(([k, v]) => (v ? [[k, String(v)]] : []))).toString();
}

export function duesSheet(p: { college: string; today: string; list: readonly DuesStudent[] }): XlsxSheet {
  const date = (iso: string | null) => (iso ? formatIndiaDate(iso) : "");
  return {
    name: "Dues",
    rows: [
      [p.college],
      [`Fees to pay, ${formatIndiaDate(p.today)}`],
      ["Student", "Roll no.", "Admission no.", "Course", "Year", "Batch", "Overdue (₹)", "Days late", "To pay (₹)", "Last reminder", "Promised date", "Phone numbers"],
      ...p.list.map((x) => [
        x.name,
        x.numberText === x.admissionNo ? "" : x.numberText,
        x.admissionNo,
        x.programmeName,
        yearLabel(x.yearNo),
        x.batchName,
        x.overdue,
        x.lateDays || null,
        x.totalDue,
        date(x.remindedOn),
        date(x.promisedOn),
        x.phones.map((t) => `${t.who}: ${t.phone}`).join(", "),
      ]),
    ],
    bold: [0, 1],
    wrap: [2],
    widths: [28, 12, 16, 18, 10, 16, 12, 10, 12, 14, 14, 60],
    freeze: { rows: 3, columns: 1 },
  };
}
