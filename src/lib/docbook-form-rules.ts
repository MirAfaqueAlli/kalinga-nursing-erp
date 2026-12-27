/**
 * The college's "Cumulative record of GNM students" worked out from the ERP, without the database.
 * An empty text is an empty box on the paper: nothing is guessed, it can be filled in by hand.
 */
import type { PublishedMark, YearComponentLine, YearResult } from "@/lib/exam-rules";
import { hoursText, type Hours, type SubjectHours } from "@/lib/hours-sheet-rules";

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
export const num = (n: number): string => String(round2(n));
const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"];
const roman = (i: number) => ROMAN[i] ?? String(i + 1);
const sum = (list: readonly number[]) => round2(list.reduce((n, x) => n + x, 0));

// ---- The two parts of the last year ----------------------------------------------------

type WithComponents = { components: ReadonlyArray<{ label: string }> };
const isInternal = (label: string) => /internal|term/i.test(label);
const isPractical = (label: string) => /practical/i.test(label);
/** The council or board holds it, not the school. */
const isCouncil = (label: string) => /council|universit|board/i.test(label);

/** Paper-II of the last year is the school's own examination: marks, but none from the council. */
export const isSchoolSubject = (c: WithComponents): boolean => c.components.length > 0 && !c.components.some((x) => isCouncil(x.label));

// ---- Marks -----------------------------------------------------------------------------

export type MarkRow = {
  label: string;
  internalMax: number;
  internalGot: string;
  examMax: number;
  examGot: string;
  max: number;
  got: string;
  /** Null while something is not known. */
  gotNumber: number | null;
};
export type MarkTable = { rows: MarkRow[]; internalMax: number; examMax: number; max: number; got: string };

type MarkCourse = { courseId: number; components: readonly YearComponentLine[] };

const markOf = (c: YearComponentLine): number | null => (c.mark === null ? null : c.mark.absent ? 0 : c.mark.marks);
const markText = (list: readonly YearComponentLine[]): string => {
  if (list.length === 0 || list.some((c) => c.mark === null || (!c.mark.absent && c.mark.marks === null))) return "";
  return list.every((c) => c.mark!.absent) ? "Absent" : num(sum(list.map((c) => markOf(c)!)));
};

/** One line for a paper: its internal marks and those of the examination. */
function markRow(label: string, list: readonly YearComponentLine[]): MarkRow {
  const internal = list.filter((c) => isInternal(c.label));
  const exam = list.filter((c) => !isInternal(c.label));
  const internalMax = sum(internal.map((c) => c.maxMarks));
  const examMax = sum(exam.map((c) => c.maxMarks));
  // A board that gives one total for the paper: that total counts, also when its parts are not known.
  const whole = exam.find((c) => c.inTotal && c.paperTotal !== undefined);
  const absent = exam.length > 0 && exam.every((c) => c.mark?.absent);
  const all = list.map(markOf);
  const gotNumber = whole ? (whole.mark?.absent ? 0 : (whole.paperTotal ?? null)) : all.length === 0 || all.includes(null) ? null : sum(all as number[]);
  return {
    label,
    internalMax,
    internalGot: markText(internal),
    examMax,
    examGot: whole && absent ? "Absent" : markText(exam),
    max: round2(internalMax + examMax),
    got: whole && absent ? "Absent" : gotNumber === null ? "" : num(gotNumber),
    gotNumber,
  };
}

/** Papers first, then practicals, numbered in the order of the curriculum. */
export function markTable(courses: readonly MarkCourse[]): MarkTable {
  const take = (practical: boolean, name: string) =>
    courses
      .map((c) => c.components.filter((x) => isPractical(x.label) === practical))
      .filter((list) => list.length > 0)
      .map((list, i) => markRow(`${name} - ${roman(i)}`, list));
  const rows = [...take(false, "Paper"), ...take(true, "Practical")];
  const known = rows.every((r) => r.gotNumber !== null);
  return {
    rows,
    internalMax: sum(rows.map((r) => r.internalMax)),
    examMax: sum(rows.map((r) => r.examMax)),
    max: sum(rows.map((r) => r.max)),
    got: rows.length > 0 && known ? num(sum(rows.map((r) => r.gotNumber!))) : "",
  };
}

export type Attempts = { attempted: boolean; repeats: number };

/** How often a student sat for these subjects. A paper missed was not sat; the paper sat most often counts. */
export function attemptsOf(courses: readonly MarkCourse[], marks: ReadonlyArray<Pick<PublishedMark, "courseId" | "componentId" | "examId" | "absent" | "marks">>): Attempts {
  let most = 0;
  for (const c of courses) {
    for (const x of c.components) {
      if (isInternal(x.label)) continue;
      const exams = new Set(marks.filter((m) => m.courseId === c.courseId && m.componentId === x.componentId && !m.absent && m.marks !== null).map((m) => m.examId));
      most = Math.max(most, exams.size);
    }
  }
  return { attempted: most > 0, repeats: Math.max(0, most - 1) };
}

export const repeatText = (a: Attempts): string => (a.repeats === 0 ? "" : a.repeats === 1 ? "Once" : a.repeats === 2 ? "Twice" : `${a.repeats} times`);

/** The latest council examination that counts in this year: its roll number and result date are printed. */
export function boardExamsOf(courses: readonly MarkCourse[]): number[] {
  const marks = courses.flatMap((c) => c.components).flatMap((x) => (isCouncil(x.label) && !isInternal(x.label) && x.mark ? [x.mark] : []));
  return [...new Map([...marks].sort((a, b) => b.publishedOn.localeCompare(a.publishedOn) || b.examId - a.examId).map((m) => [m.examId, m.examId])).values()];
}

export type YearSummary = { total: string; got: string; pct: string };

const pctText = (got: number, max: number) => (max > 0 ? `${num((got / max) * 100)}%` : "");

/** Total, marks obtained and percentage; only the total while a paper is not known. */
export function yearSummary(tables: readonly MarkTable[]): YearSummary {
  const max = sum(tables.map((t) => t.max));
  const known = tables.length > 0 && max > 0 && tables.every((t) => t.rows.length === 0 || t.got !== "");
  const got = known ? sum(tables.flatMap((t) => t.rows.map((r) => r.gotNumber!))) : null;
  return { total: max > 0 ? num(max) : "", got: got === null ? "" : num(got), pct: got === null ? "" : pctText(got, max) };
}

/** The whole course: marks only when every year is passed. */
export function wholeCourse(years: ReadonlyArray<{ tables: readonly MarkTable[]; status: YearResult["status"] }>): YearSummary {
  const all = yearSummary(years.flatMap((y) => y.tables));
  return years.length > 0 && years.every((y) => y.status === "pass") ? all : { ...all, got: "", pct: "" };
}

// ---- Hours -----------------------------------------------------------------------------

export type HourRow = { title: string; theory: string; theoryGot: string; practical: string; practicalGot: string };
export type HourBlock = { title: string | null; rows: HourRow[]; total: Omit<HourRow, "title">; all: string };

const isTheoryPart = (code: string) => code === "theory" || code === "tutorial";
const hrs = (n: number) => (n > 0 ? `${hoursText(n)} hrs.` : "");
const weeksText = (n: number | null | undefined) => (n ? ` (${num(n)} ${n === 1 ? "week" : "weeks"})` : "");

/** "208 / 214": attended and held. Hours from before the ERP are only known as attended. */
export function gotHours(list: readonly Pick<Hours, "attended" | "held" | "before">[]): string {
  const attended = sum(list.map((h) => h.attended + h.before));
  const held = sum(list.map((h) => h.held));
  if (attended === 0 && held === 0) return "";
  return list.some((h) => h.before > 0) ? hoursText(attended) : `${hoursText(attended)} / ${hoursText(held)}`;
}

const theoryOf = (x: SubjectHours) => x.parts.filter((p) => isTheoryPart(p.part.code)).map((p) => p.hours);
const practicalOf = (x: SubjectHours) => x.parts.filter((p) => !isTheoryPart(p.part.code)).map((p) => p.hours);
const needed = (list: readonly Hours[]) => sum(list.map((h) => h.needed));
const inHospital = (x: SubjectHours) => sum(x.parts.filter((p) => p.part.code === "clinical" || p.part.code === "internship").map((p) => p.hours.needed));

export function hourBlock(
  title: string | null,
  subjects: readonly SubjectHours[],
  weeks: { theory: number | null; practical: Readonly<Record<number, number>> },
): HourBlock {
  const rows = subjects.map((x): HourRow => {
    const lab = sum(x.parts.filter((p) => p.part.code === "practical").map((p) => p.hours.needed));
    const ward = inHospital(x);
    const practical = lab > 0 && ward > 0 ? `${hoursText(lab)} (Lab) + ${hrs(ward)}` : hrs(needed(practicalOf(x)));
    return {
      title: x.title,
      theory: hrs(needed(theoryOf(x))),
      theoryGot: gotHours(theoryOf(x)),
      practical: practical && `${practical}${weeksText(weeks.practical[x.ccId])}`,
      practicalGot: gotHours(practicalOf(x)),
    };
  });
  const theory = subjects.flatMap(theoryOf);
  const practical = subjects.flatMap(practicalOf);
  // The weeks together only when they are known for every subject taught in the hospital.
  const allWeeks = subjects.every((x) => inHospital(x) === 0 || weeks.practical[x.ccId] !== undefined);
  const practicalWeeks = allWeeks ? sum(subjects.map((x) => weeks.practical[x.ccId] ?? 0)) : null;
  const [t, p] = [needed(theory), needed(practical)];
  return {
    title,
    rows,
    total: {
      theory: hrs(t) && `${hrs(t)}${weeksText(weeks.theory)}`,
      theoryGot: gotHours(theory),
      practical: hrs(p) && `${hrs(p)}${weeksText(practicalWeeks)}`,
      practicalGot: gotHours(practical),
    },
    all: t > 0 && p > 0 ? hrs(t + p) : "",
  };
}

/** The clinical areas printed on the form. */
export const CLINICAL_AREAS = ["Medical Surgical Nursing", "Community Health Nursing", "Child Health Nursing", "Midwifery & Gynaecology Nursing", "Mental Health Nursing"];

/** "Internship: Child Health Nursing" is printed as its area. */
const areaName = (title: string) => title.replace(/^internship\s*[:-]\s*/i, "");

const isInternship = (x: SubjectHours) => x.parts.some((p) => p.part.code === "internship") && theoryOf(x).length === 0;

/** The last year in three tables: Paper-I (council), Paper-II (school) and the clinical area of the internship. */
export function lastYearBlocks(
  subjects: readonly SubjectHours[],
  school: ReadonlySet<number>,
  label: string,
  weeks: { theory: number | null; practical: Readonly<Record<number, number>> },
): HourBlock[] {
  const year = { ...weeks, theory: null };
  const area = subjects.filter(isInternship);
  const rest = subjects.filter((x) => !isInternship(x));
  const clinical = hourBlock(`${label} CLINICAL AREA`, area.map((x) => ({ ...x, title: areaName(x.title) })), year);
  // One entry for the whole internship: the areas of the form stay open, its hours are the total.
  if (area.length === 1) clinical.rows = CLINICAL_AREAS.map((title) => ({ title, theory: "", theoryGot: "", practical: "", practicalGot: "" }));
  return [
    hourBlock(`${label} PAPER - I`, rest.filter((x) => !school.has(x.ccId)), year),
    hourBlock(`${label} PAPER - II`, rest.filter((x) => school.has(x.ccId)), year),
    clinical,
  ].filter((b) => b.rows.length > 0);
}

// ---- Leave -----------------------------------------------------------------------------

export type LeaveRow = { label: string; annualTotal: string; annualTaken: string; sickTotal: string; sickTaken: string; noSickLeave: boolean; studyLeave: string; remarks: string };

const days = (n: number) => `${num(n)} ${n === 1 ? "day" : "days"}`;

/** A year's leave. While the year still runs, nothing taken yet stays open instead of "No sick leave". */
export function leaveRow(p: {
  label: string;
  types: ReadonlyArray<{ leaveTypeName: string; allowedDays: number; availedDays: number }>;
  /** The student has studied this year to its end. */
  over: boolean;
  studyLeave: readonly string[];
  remark: string;
}): LeaveRow {
  const pick = (re: RegExp) => p.types.filter((t) => re.test(t.leaveTypeName));
  const allowed = (list: typeof p.types) => sum(list.map((t) => t.allowedDays));
  const taken = (list: typeof p.types) => sum(list.map((t) => t.availedDays));
  const annual = pick(/annual/i);
  const sick = pick(/sick|medical/i);
  // The form has no column for other kinds of leave: they are named under the remarks.
  const others = p.types.filter((t) => !annual.includes(t) && !sick.includes(t) && t.availedDays > 0).map((t) => `${t.leaveTypeName}: ${days(t.availedDays)}`);
  return {
    label: p.label,
    annualTotal: allowed(annual) > 0 ? days(allowed(annual)) : "",
    annualTaken: taken(annual) > 0 || (p.over && annual.length > 0) ? days(taken(annual)) : "",
    sickTotal: taken(sick) > 0 ? days(allowed(sick)) : "",
    sickTaken: taken(sick) > 0 ? days(taken(sick)) : "",
    noSickLeave: p.over && taken(sick) === 0,
    studyLeave: p.studyLeave.join(", "),
    remarks: [p.remark, ...others].filter(Boolean).join("; "),
  };
}

// ---- Who the student is ----------------------------------------------------------------

export type FormAddress = { addressType: string | null; addressTypeLabel: string | null; postOffice: string | null; district: string | null; isActive: boolean };

/** Post office and district of the home address. */
export function homeAddress(list: readonly FormAddress[]): { postOffice: string; district: string } {
  const live = list.filter((a) => a.isActive && (a.postOffice || a.district));
  const kind = (re: RegExp) => live.find((a) => re.test(`${a.addressType ?? ""} ${a.addressTypeLabel ?? ""}`));
  const home = kind(/permanent/i) ?? kind(/current/i);
  return { postOffice: home?.postOffice ?? "", district: home?.district ?? "" };
}
