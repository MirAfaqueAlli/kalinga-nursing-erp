/** Preparing an exam: which papers it has, when, and what stands in the way of a date. Pure. */

import type { MarksBy } from "@/lib/exam-rules";
import { formatIndiaDate, isValidIsoDate } from "@/lib/leave-rules";
import { addDaysIso, formatTimeShort, getIsoDayOfWeek, timesOverlap, timeToMinutes } from "@/lib/timetable-rules";

/** A paper as typed on the schedule page. Empty text: not filled in yet. */
export type DraftPaper = {
  offeringId: number;
  examTypeId: number;
  date: string;
  start: string;
  end: string;
  max: string;
  pass: string;
};

/** What the schedule page sends. */
export type ExamDraft = {
  examId: number | null;
  /** `updated_at` of the exam when the page was opened. */
  was: string | null;
  batchId: number;
  ayId: number;
  yearNo: number;
  name: string;
  kind: "internal" | "final";
  noClasses: boolean;
  hallTicket: boolean;
  marksBy: MarksBy;
  counts: boolean;
  /** The marks are the total of the paper and its internal marks, as a board gives them. */
  withInternal: boolean;
  papers: DraftPaper[];
};

export type MarkPart = { examTypeId: number; name: string; max: number; pass: number };

/**
 * The internal marks that belong to a paper: the internal part standing right before it among
 * the subject's parts in the Curriculum. "Internal 25, Theory 75, Internal practical 50, Practical 50".
 */
export function internalPartOf<P extends MarkPart>(parts: readonly P[], examTypeId: number): P | null {
  const own = parts.filter((p) => p.max > 0);
  const at = own.findIndex((p) => p.examTypeId === examTypeId);
  const isInternal = (p: P | undefined) => !!p && /internal/i.test(p.name);
  return at > 0 && !isInternal(own[at]) && isInternal(own[at - 1]) ? own[at - 1] : null;
}

/** Full and pass marks of a paper together with its internal marks: 25/13 and 75/38 make 100/50. */
export function withInternalMarks(paper: { max: number; pass: number }, internal: { max: number; pass: number }): { max: number; pass: number } {
  const max = paper.max + internal.max;
  // Pass marks are a share rounded up for each part, so the smaller share is the real one.
  const share = Math.min(...[paper, internal].flatMap((p) => (p.pass > 0 ? [p.pass / p.max] : [])), 1);
  return { max, pass: paper.pass > 0 || internal.pass > 0 ? Math.floor(share * max + 1e-9) : 0 };
}

export const paperId = (p: { offeringId: number; examTypeId: number | null }) => `${p.offeringId}:${p.examTypeId ?? 0}`;

/** A day or time that is taken already, for the batch of the exam. */
export type OtherPaper = { label: string; date: string; start: string; end: string };

export type BatchDays = {
  /** Days without classes, from the calendar and other exams. */
  off: ReadonlyArray<{ title: string; from: string; to: string }>;
  /** Hospital duty: how many students of the batch are away on a day. */
  duty: Readonly<Record<string, number>>;
  students: number;
  others: readonly OtherPaper[];
};

export const NO_DAYS: BatchDays = { off: [], duty: {}, students: 0, others: [] };

const wholeNumber = (v: string) => (/^\d{1,4}$/.test(v.trim()) ? Number(v.trim()) : null);
const isTime = (v: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(v);

/** Length of a paper in minutes, 0 while a time is missing or wrong. */
export function paperMinutes(p: Pick<DraftPaper, "start" | "end">): number {
  if (!isTime(p.start) || !isTime(p.end)) return 0;
  return Math.max(0, timeToMinutes(p.end) - timeToMinutes(p.start));
}

/** "10:00" and 180 minutes: "13:00". Empty without a start or a length, or past midnight. */
export function endOf(start: string | null, minutes: number): string {
  if (!start || minutes <= 0) return "";
  const end = timeToMinutes(start) + minutes;
  if (end >= 24 * 60) return "";
  return `${String(Math.floor(end / 60)).padStart(2, "0")}:${String(end % 60).padStart(2, "0")}`;
}

/** "10:00 am" */
export function clock(time: string | null | undefined): string {
  if (!time) return "";
  const [h, m] = formatTimeShort(time).split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
}

/** "10:00 am – 1:00 pm" */
export const clockSpan = (start: string | null, minutes: number) => {
  const end = endOf(start, minutes);
  return end ? `${clock(start)} – ${clock(end)}` : clock(start);
};

const WEEKDAY = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
export const weekday = (iso: string) => WEEKDAY[getIsoDayOfWeek(iso) - 1];

/** Must be put right: before saving, and with `publish` also what is still empty. */
export function paperError(p: DraftPaper, publish: boolean): string | null {
  if (p.date && !isValidIsoDate(p.date)) return "Wrong date";
  if (p.start && !isTime(p.start)) return "Wrong start time";
  if (p.end && !isTime(p.end)) return "Wrong end time";
  if (p.start && p.end && paperMinutes(p) === 0) return "Ends before it starts";
  if (paperMinutes(p) > 600) return "Longer than 10 hours";
  const max = p.max.trim() ? wholeNumber(p.max) : 0;
  const pass = p.pass.trim() ? wholeNumber(p.pass) : 0;
  if (max === null) return "Full marks: whole number";
  if (pass === null) return "Pass marks: whole number";
  if (p.max.trim() && max === 0) return "Full marks can't be 0";
  if (max > 0 && pass > max) return "Pass marks above full marks";
  if (!publish) return null;
  if (!p.date) return "Date missing";
  if (!p.start || !p.end) return "Time missing";
  if (max === 0) return "Full marks missing";
  if (!p.pass.trim()) return "Pass marks missing";
  return null;
}

/** Two papers of the class at the same time: this exam's (by `paperId`) and those of its other exams. */
export function paperClashes(papers: readonly DraftPaper[], others: readonly OtherPaper[], label: (p: DraftPaper) => string): Map<string, string> {
  const out = new Map<string, string>();
  const at = (a: DraftPaper, b: { date: string; start: string; end: string }) =>
    !!a.date && a.date === b.date && timesOverlap(a.start || "0:00", a.end || "0:00", b.start || "0:00", b.end || "0:00");
  for (const p of papers) {
    const own = papers.find((x) => x !== p && at(p, x));
    const other = others.find((x) => at(p, x));
    if (own) out.set(paperId(p), `Same time as ${label(own)}`);
    else if (other) out.set(paperId(p), `Same time as ${other.label}`);
  }
  return out;
}

/** Worth a look, but allowed: holidays, Sundays, hospital duty, days gone by. */
export function dayNotes(date: string, days: BatchDays, today: string): string[] {
  if (!isValidIsoDate(date)) return [];
  const out: string[] = [];
  if (date < today) out.push("This day is over");
  const off = days.off.find((x) => x.from <= date && date <= x.to);
  if (off) out.push(off.title);
  else if (getIsoDayOfWeek(date) === 7) out.push("Sunday");
  const away = days.duty[date] ?? 0;
  if (away > 0) out.push(away >= days.students ? "Hospital duty" : `${away} of ${days.students} students on hospital duty`);
  return out;
}

/** Dates for papers in a row from the first one, leaving out Sundays, holidays and hospital duty. */
export function spreadDates(first: string, every: number, n: number, days: BatchDays): string[] {
  const out: string[] = [];
  if (!isValidIsoDate(first) || every < 1) return out;
  const free = (d: string) => dayNotes(d, days, "0000-01-01").length === 0;
  let d = first;
  for (let tries = 0; out.length < n && tries < 400; tries += 1) {
    if (out.length === 0 || free(d)) {
      out.push(d);
      d = addDaysIso(d, every);
    } else d = addDaysIso(d, 1);
  }
  return out;
}

/** First and last day of an exam, from its papers. */
export function examDays(dates: ReadonlyArray<string | null>): { startDate: string | null; endDate: string | null } {
  const all = dates.filter((d): d is string => !!d).sort();
  return { startDate: all[0] ?? null, endDate: all[all.length - 1] ?? null };
}

export type PlacedPaper = { key: string; label: string; date: string | null; start: string | null; minutes: number };

/** What the class has to hear after a published schedule was changed, one line for each paper. */
export function scheduleChanges(before: readonly PlacedPaper[], after: readonly PlacedPaper[]): Array<{ key: string; text: string }> {
  const was = new Map(before.map((p) => [p.key, p]));
  const is = new Set(after.map((p) => p.key));
  const at = (p: PlacedPaper) => `${formatIndiaDate(p.date)}, ${clockSpan(p.start, p.minutes)}`;
  return [
    ...after.flatMap((p) => {
      const old = was.get(p.key);
      if (!old) return [{ key: p.key, text: `New: ${p.label}, ${at(p)}` }];
      return old.date === p.date && old.start === p.start && old.minutes === p.minutes ? [] : [{ key: p.key, text: `${p.label}: now ${at(p)}` }];
    }),
    ...before.filter((p) => !is.has(p.key)).map((p) => ({ key: p.key, text: `${p.label}: taken out` })),
  ];
}

/** The first lines that fit in a bell message, and how many more. */
export function shortList(lines: readonly string[], show = 3): string {
  return lines.length <= show ? lines.join("; ") : `${lines.slice(0, show).join("; ")}; and ${lines.length - show} more`;
}

export type ExamStage = "draft" | "coming" | "now" | "marks" | "published" | "cancelled";
export const STAGE_LABEL: Record<ExamStage, string> = {
  draft: "Not published",
  coming: "Coming",
  now: "Going on",
  marks: "Marks to enter",
  published: "Results out",
  cancelled: "Cancelled",
};

/** Where an exam stands today, from its status and dates. */
export function examStage(e: { status: string; startDate: string | null; endDate: string | null; papers: number; lockedPapers: number }, today: string): ExamStage {
  if (e.status === "draft" || e.status === "published" || e.status === "cancelled") return e.status;
  if (e.startDate && today < e.startDate) return "coming";
  if (e.endDate && today > e.endDate) return "marks";
  return e.startDate ? "now" : "coming";
}

/** A name to begin with: "Unit Test, 1st Year, 2026-27". */
export const examName = (types: readonly string[], year: string, ay: string) => [types.join(" and ") || "Exam", year, ay].filter(Boolean).join(", ");

/** Whether an exam type is usually a final exam: only the first suggestion, it can be changed. */
export const looksFinal = (typeName: string) => /universit|council|board|college|school|final|annual/i.test(typeName);

/** Papers in the order they are written; those without a date last. */
export const inOrder = (a: { examDate: string | null; startTime: string | null }, b: { examDate: string | null; startTime: string | null }) =>
  (a.examDate ?? "9999").localeCompare(b.examDate ?? "9999") || (a.startTime ?? "").localeCompare(b.startTime ?? "");
