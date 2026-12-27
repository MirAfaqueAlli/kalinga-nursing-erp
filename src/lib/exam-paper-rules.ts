/** Hall tickets, duties, and the Excel files of an exam, without the database. */
import { markText, type ResultCell } from "@/lib/exam-marks-rules";
import { passMarksText, type CategoryPass } from "@/lib/exam-rules";
import { clockSpan } from "@/lib/exam-schedule-rules";
import { formatIndiaDate } from "@/lib/leave-rules";
import type { XlsxCell, XlsxSheet } from "@/lib/xlsx-write";

// ---- Hall tickets --------------------------------------------------------------------

export type TicketState = "given" | "held" | "open";

/** Given, held back, or not checked yet. */
export const ticketStateOf = (t: { ticketId: number | null; isEligible: boolean }): TicketState => (t.ticketId === null ? "open" : t.isEligible ? "given" : "held");

// ---- Student -------------------------------------------------------------------------

/** The paper a student has to write next; null when all are over. */
export function nextPaper<P extends { examDate: string | null; startTime: string | null; durationMin: number }>(papers: readonly P[], today: string, nowMin: number): P | null {
  const over = (p: P) => {
    if (p.examDate === null) return true;
    if (p.examDate !== today) return p.examDate < today;
    const [h, m] = (p.startTime ?? "23:59").split(":").map(Number);
    return h * 60 + m + p.durationMin <= nowMin;
  };
  const left = papers.filter((p) => !over(p)).sort((a, b) => `${a.examDate} ${a.startTime}`.localeCompare(`${b.examDate} ${b.startTime}`));
  return left[0] ?? null;
}

/** "Today", "Tomorrow", "In 5 days". */
export function daysUntil(date: string, today: string): string {
  const days = Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
  return days <= 0 ? "Today" : days === 1 ? "Tomorrow" : `In ${days} days`;
}

/** Full marks of what is written on the day, without internal marks that come into the same total. */
export const writtenMarks = (p: { maxMarks: number; internalPart: { max: number } | null }): number => p.maxMarks - (p.internalPart?.max ?? 0);

/** The last marks of a paper to write again. */
export const lastMarks = (marks: number | null, absent: boolean, notPermitted: boolean): string => (notPermitted ? "Not permitted" : markText({ marks, absent }) || "–");

// ---- Invigilation --------------------------------------------------------------------

export type Duty = { staffId: number; role: string };

/** What has to be saved so that a paper has exactly these invigilators. */
export function dutyChanges(before: readonly Duty[], after: readonly Duty[]): { put: Duty[]; off: number[] } {
  const was = new Map(before.map((d) => [d.staffId, d.role]));
  const is = new Set(after.map((d) => d.staffId));
  return { put: after.filter((d) => was.get(d.staffId) !== d.role), off: before.filter((d) => !is.has(d.staffId)).map((d) => d.staffId) };
}

// ---- Excel ---------------------------------------------------------------------------

type About = { college: string; exam: string; batch: string };
type Paper = { courseCode: string; courseTitle: string; componentLabel: string; maxMarks: number; passMarks: number };
type Student = { rollNo: string | null; admissionNo: string; name: string };

const top = (a: About, what: string): XlsxCell[][] => [[a.college], [`${what}: ${a.exam}, ${a.batch}`]];
const minus = (n: number) => Number(n.toFixed(2));

/** A mark as a number, so Excel can add it up; AB as a text. */
export const markCell = (m: Pick<ResultCell, "marks" | "absent"> | undefined): XlsxCell => (!m ? null : m.absent ? markText(m) : m.marks);

export function timetableSheet(p: About & { papers: ReadonlyArray<Paper & { examDate: string | null; startTime: string | null; durationMin: number; internalPart: { max: number } | null }> }): XlsxSheet {
  return {
    name: "Timetable",
    rows: [
      ...top(p, "Timetable"),
      ["Date", "Time", "Code", "Subject", "Exam type", "Full marks", "Pass marks"],
      ...p.papers.map((x) => [x.examDate ? formatIndiaDate(x.examDate) : null, clockSpan(x.startTime, x.durationMin) || null, x.courseCode, x.courseTitle, x.componentLabel, writtenMarks(x), x.internalPart ? null : x.passMarks]),
    ],
    bold: [0, 1, 2],
    widths: [12, 22, 11, 34, 28, 11, 11],
  };
}

/** The marks of one paper, in the order of the marks sheet: a filled column can be copied back into it. */
export function marksSheet(p: About & { paper: Paper; categories?: readonly CategoryPass[]; rows: ReadonlyArray<Student & { marks: number | null; absent: boolean; remarks: string | null }> }): XlsxSheet {
  return {
    name: "Marks",
    rows: [
      ...top(p, `${p.paper.courseTitle} (${p.paper.courseCode})`),
      [`Full marks ${p.paper.maxMarks}, pass marks ${passMarksText(p.paper, p.categories ?? [])}. AB for absent.`],
      ["Roll no.", "Admission no.", "Student", "Marks", "Note"],
      ...p.rows.map((r) => [r.rollNo, r.admissionNo, r.name, markCell(r), r.remarks]),
    ],
    bold: [0, 1, 3],
    widths: [14, 18, 34, 10, 34],
    freeze: { rows: 4, columns: 0 },
  };
}

export type SheetResult = Student & {
  marks: Record<number, ResultCell | undefined>;
  total: number;
  max: number;
  pct: number;
  grade: string | null;
  failedPapers: number;
  pendingPapers: number;
  status: string;
  withheldAt: string | null;
  examRoll: string | null;
};

/** The result of a student in words. */
export function resultWord(r: Pick<SheetResult, "status" | "failedPapers" | "pendingPapers" | "withheldAt">): string {
  const word =
    r.status === "not_permitted"
      ? "Not permitted"
      : r.pendingPapers > 0
        ? `${r.pendingPapers} ${r.pendingPapers === 1 ? "mark" : "marks"} missing`
        : r.status === "pass"
          ? "Pass"
          : r.status === "absent"
            ? "Absent"
            : `${r.failedPapers} not passed`;
  return r.withheldAt ? `${word}, on hold` : word;
}

export function resultsSheet(p: About & { papers: ReadonlyArray<Paper & { scheduleId: number }>; several: boolean; rows: readonly SheetResult[] }): XlsxSheet {
  // The exam roll no. only when there are any.
  const rolls = p.rows.some((r) => r.examRoll);
  return {
    name: "Results",
    rows: [
      ...top(p, "Results"),
      ["Roll no.", "Admission no.", "Student", ...(rolls ? ["Exam roll no."] : []), ...p.papers.map((x) => `${x.courseTitle}${p.several ? `, ${x.componentLabel}` : ""} (${x.maxMarks})`), "Total", "Out of", "%", "Grade", "Result"],
      ...p.rows.map((r) => {
        const done = r.status !== "not_permitted" && r.pendingPapers === 0;
        return [
          r.rollNo,
          r.admissionNo,
          r.name,
          ...(rolls ? [r.examRoll] : []),
          ...p.papers.map((x) => markCell(r.marks[x.scheduleId])),
          r.status === "not_permitted" ? null : minus(r.total),
          done ? minus(r.max) : null,
          done ? minus(r.pct) : null,
          done ? r.grade : null,
          resultWord(r),
        ];
      }),
    ],
    bold: [0, 1],
    wrap: [2],
    widths: [14, 18, 30, ...(rolls ? [16] : []), ...p.papers.map(() => 15), 9, 9, 9, 8, 20],
    freeze: { rows: 3, columns: 3 },
  };
}
