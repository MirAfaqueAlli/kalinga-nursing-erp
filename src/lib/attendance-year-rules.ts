/** The full-year sheet (pure): which columns a subject has, how a percentage is shown, and its Excel sheet. */
import { formatIndiaDate } from "@/lib/leave-rules";
import type { XlsxSheet } from "@/lib/xlsx-write";

export type Part = "theory" | "practical";
export const PART_LABELS: Record<Part, string> = { theory: "Theory", practical: "Practical" };

type Bucket = { classesHeld: number; classesAttended: number; percentage: number | null };
export type YearParts = { offeringId: number } & Record<Part, Bucket>;

export type YearSubject = {
  offeringId: number;
  title: string;
  /** The parts the syllabus has hours for. */
  planned: readonly Part[];
  /** Classes that are over and nobody marked. */
  open: number;
};
export type YearColumn = { offeringId: number; title: string; part: Part; open: number };

/**
 * One column for each part of a subject: those with a class, and those of the syllabus even
 * before their first class, so a missing part is seen. A subject with neither gets one.
 */
export function yearColumns(subjects: readonly YearSubject[], students: ReadonlyArray<{ parts: readonly YearParts[] }>): YearColumn[] {
  const held = new Set(
    students.flatMap((s) => s.parts.flatMap((x) => (["theory", "practical"] as const).filter((p) => x[p].classesHeld > 0).map((p) => `${x.offeringId}-${p}`))),
  );
  return subjects.flatMap((x) => {
    const own = (["theory", "practical"] as const).filter((p) => x.planned.includes(p) || held.has(`${x.offeringId}-${p}`));
    return (own.length > 0 ? own : (["theory"] as const)).map((part) => ({ offeringId: x.offeringId, title: x.title, part, open: x.open }));
  });
}

/** "low": below the minimum. "early": below it too, but with too few classes to judge. */
export type YearTone = "low" | "early" | null;
export type YearCell = { percentage: number | null; attended: number; held: number; tone: YearTone };

/** The student's cell in a column. */
export function yearCell(
  parts: readonly YearParts[],
  column: Pick<YearColumn, "offeringId" | "part">,
  min: Record<Part, number>,
  lowAfter: number,
): YearCell {
  const own = parts.find((x) => x.offeringId === column.offeringId)?.[column.part];
  if (!own || own.percentage === null) return { percentage: null, attended: 0, held: 0, tone: null };
  const below = own.percentage < min[column.part];
  return {
    percentage: own.percentage,
    attended: own.classesAttended,
    held: own.classesHeld,
    tone: !below ? null : own.classesHeld >= lowAfter ? "low" : "early",
  };
}

export type YearStudent = {
  name: string;
  rollNo: string | null;
  admissionNo: string;
  regNo: string | null;
  cells: readonly YearCell[];
  overall: number | null;
  lowSubjects: number;
};

/** The sheet for Excel: percentages stay numbers, empty where no class was held yet. */
export function yearSheet(p: {
  college: string;
  title: string;
  year: string;
  /** What else must be said: up to when, classes not marked. */
  notes: readonly string[];
  /** "Below 80%" */
  lowLabel: string;
  columns: readonly YearColumn[];
  students: readonly YearStudent[];
}): XlsxSheet {
  const about = [[p.college], [`Attendance, ${p.title}, ${p.year}`], ...p.notes.map((x) => [x])];
  return {
    name: p.year,
    rows: [
      ...about,
      [
        "Roll no.",
        "Admission no.",
        "Registration no.",
        "Student",
        ...p.columns.map((c) => `${c.title}, ${c.part} %`),
        "Overall %",
        `Subjects ${p.lowLabel.toLowerCase()}`,
      ],
      ...p.students.map((x) => [x.rollNo, x.admissionNo, x.regNo, x.name, ...x.cells.map((c) => c.percentage), x.overall, x.lowSubjects]),
    ],
    bold: [0, 1],
    wrap: [about.length],
    widths: [12, 16, 18, 30, ...p.columns.map(() => 16), 11, 14],
    freeze: { rows: about.length + 1, columns: 4 },
  };
}

/** What must be said beside the percentages, on screen, on paper and in Excel. */
export function yearNotes(p: {
  /** While the year is running: today. */
  today: string | null;
  unmarked: number;
  lowLabel: string;
  lowAfter: number;
  hasEarly: boolean;
  hasPractical: boolean;
}): { upTo: string | null; unmarked: string | null; legend: string } {
  const below = p.lowLabel.toLowerCase();
  return {
    upTo: p.today ? `up to ${formatIndiaDate(p.today)}` : null,
    unmarked:
      p.unmarked > 0
        ? `${p.unmarked} ${p.unmarked === 1 ? "class is" : "classes are"} not marked yet, so these percentages can still change.`
        : null,
    legend: [
      `Red: ${below}.`,
      p.hasEarly ? `Grey: ${below}, but fewer than ${p.lowAfter} classes held so far.` : null,
      "–: no class counted yet.",
      p.unmarked > 0 ? "Yellow with !: classes not marked." : null,
      p.hasPractical ? "Practical: practical classes in the college; hospital duty is kept in Clinical." : null,
    ]
      .filter(Boolean)
      .join(" "),
  };
}
