/** The monthly register (pure): its months, how many came on a day, and its Excel sheet. */
import type { Mark, RegisterCell } from "@/lib/attendance-day-rules";
import { shiftMonth } from "@/lib/staff-attendance-rules";
import type { XlsxSheet } from "@/lib/xlsx-write";

/** From the latest month back to the first; the open one is there even when it lies outside. */
export function registerMonths(first: string | null, last: string, open: string): string[] {
  const out: string[] = [];
  for (let m = last; first && m >= first; m = shiftMonth(m, -1)) out.push(m);
  return out.includes(open) ? out : [...out, open].sort().reverse();
}

/** Came to at least one class that day; null when they were at the hospital instead. */
export const cameToCollege = (marks: readonly Mark[]): boolean | null =>
  marks.length > 0 && marks.every((m) => m === "hospital_duty") ? null : marks.some((m) => m === "present" || m === "on_duty");

export type RegisterDay = {
  date: string;
  /** Why there are no classes; null: a day with classes. */
  off: string | null;
  /** Classes that are over and nobody marked. */
  open: number;
  /** Students who came; null: no attendance that day. */
  came: number | null;
};

export type RegisterStudent = {
  name: string;
  rollNo: string | null;
  admissionNo: string;
  regNo: string | null;
  cells: ReadonlyArray<RegisterCell | null>;
  held: number;
  attended: number;
  absent: number;
  leave: number;
  percentage: number | null;
};

export const REGISTER_LETTERS = "P present, A absent, L leave, D on duty, H hospital duty, 3/4 came to 3 of 4 classes.";

/** The register as an Excel sheet: numbers stay numbers, a day without classes is "-". */
export function registerSheet(p: {
  college: string;
  title: string;
  month: string;
  days: readonly RegisterDay[];
  students: readonly RegisterStudent[];
}): XlsxSheet {
  const about = [
    [p.college],
    [`Attendance register, ${p.title}, ${p.month}`],
    [`${REGISTER_LETTERS} - no classes. ! a class was not marked.`],
  ];
  const head = [
    "Roll no.",
    "Admission no.",
    "Registration no.",
    "Student",
    ...p.days.map((d) => `${Number(d.date.slice(8))}${d.open > 0 ? "!" : ""}`),
    "Classes",
    "Attended",
    "Absent",
    "Leave",
    "%",
  ];
  const total = ["", "", "", "Students present", ...p.days.map((d) => d.came)];
  return {
    name: p.month,
    rows: [
      ...about,
      head,
      ...p.students.map((x) => [
        x.rollNo,
        x.admissionNo,
        x.regNo,
        x.name,
        ...x.cells.map((cell, i) => cell?.text ?? (p.days[i].off ? "-" : null)),
        x.held,
        x.attended,
        x.absent,
        x.leave,
        x.percentage,
      ]),
      total,
    ],
    bold: [0, 1, about.length, about.length + p.students.length + 1],
    widths: [12, 16, 18, 30, ...p.days.map(() => 5), 9, 9, 9, 9, 9],
    freeze: { rows: about.length + 1, columns: 4 },
  };
}
