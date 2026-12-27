/**
 * Who is low in attendance, close to it, and who may be warned again. Pure: no database access.
 * The minimum itself is checked in `attendance-rules.ts`; here a student's subjects are put in words.
 */

/** So many points above the minimum still count as close to it. */
export const CLOSE_MARGIN_SETTING = "attendance.close_margin";
export const DEFAULT_CLOSE_MARGIN = 5;
/** Warned within so many days: left out of the next warning unless asked for. */
export const WARN_AGAIN_SETTING = "attendance.warn_again_days";
export const DEFAULT_WARN_AGAIN_DAYS = 7;

/** Before so many classes of a kind, a subject is not called low: one missed class says nothing yet. */
export const LOW_AFTER_SETTING = "attendance.low_after_classes";
export const DEFAULT_LOW_AFTER = 5;

export type SubjectAttendance = {
  title: string;
  /** Null when no such class was held, or too few to judge. */
  theory: number | null;
  practical: number | null;
};

type Held = { classesHeld: number; percentage: number | null };

/** A subject's percentages as far as there are enough classes to judge them. */
export function judgedSubject(x: { title: string; theory: Held; practical: Held }, lowAfter: number): SubjectAttendance {
  const judged = (part: Held) => (part.classesHeld >= lowAfter ? part.percentage : null);
  return { title: x.title, theory: judged(x.theory), practical: judged(x.practical) };
}

export type Minimums = { theory: number; practical: number };

export type LowLevel = "low" | "close" | "ok" | "none";

export type WeakSubject = {
  title: string;
  percentage: number;
  /** Named only for a subject with both theory and practical classes. */
  part: "theory" | "practical" | null;
  /** Points above the minimum; below zero: low. */
  margin: number;
};

/** A subject by the part that is furthest behind its minimum; null while there is nothing to judge. */
function weakPart(x: SubjectAttendance, min: Minimums): WeakSubject | null {
  const parts = (["theory", "practical"] as const).flatMap((part) => {
    const percentage = x[part];
    return percentage === null ? [] : [{ part, percentage, margin: percentage - min[part] }];
  });
  if (parts.length === 0) return null;
  const worst = parts.reduce((a, b) => (b.margin < a.margin ? b : a));
  return { title: x.title, ...worst, part: parts.length > 1 ? worst.part : null };
}

/**
 * How a student stands: the subjects at that level, weakest first. A student who is not
 * low still gets their weakest subject, so the list can show it.
 */
export function studentStanding(
  subjects: readonly SubjectAttendance[],
  min: Minimums,
  closeMargin: number,
): { level: LowLevel; subjects: WeakSubject[] } {
  const all = subjects
    .flatMap((x) => weakPart(x, min) ?? [])
    .sort((a, b) => a.margin - b.margin || a.title.localeCompare(b.title));
  if (all.length === 0) return { level: "none", subjects: [] };
  const low = all.filter((x) => x.margin < 0);
  if (low.length > 0) return { level: "low", subjects: low };
  const close = all.filter((x) => x.margin < closeMargin);
  if (close.length > 0) return { level: "close", subjects: close };
  return { level: "ok", subjects: all.slice(0, 1) };
}

/** One decimal, never rounded up: 79.96 must not read 80%. */
export function pctText(value: number | null): string {
  if (value === null) return "–";
  return `${Math.floor(value * 10 + 1e-6) / 10}%`;
}

export function subjectText(x: Pick<WeakSubject, "title" | "part" | "percentage">): string {
  return `${x.title}${x.part ? `, ${x.part}` : ""} ${pctText(x.percentage)}`;
}

/** Whether the overall percentage is below what the classes held so far ask for. */
export function isOverallLow(x: { overall: number | null; theory: number | null; practical: number | null }, min: Minimums): boolean {
  if (x.overall === null) return false;
  const least = Math.min(x.theory === null ? Infinity : min.theory, x.practical === null ? Infinity : min.practical);
  return x.overall < least;
}

export type LowShow = "low" | "close";

export function readShow(raw: unknown): LowShow {
  return raw === "close" ? "close" : "low";
}

/** Names for the two choices; the numbers only when theory and practical ask for the same. */
export function showLabels(min: Minimums, closeMargin: number): Record<LowShow, string> {
  const same = min.theory === min.practical;
  return {
    low: same ? `Below ${min.theory}%` : "Below the minimum",
    close: same ? `Close to ${min.theory}% (${min.theory}–${Math.min(100, min.theory + closeMargin)}%)` : "Close to the minimum",
  };
}

/** Lowest overall first; without a class yet last. */
export function byLowest(a: { overall: number | null; name: string }, b: { overall: number | null; name: string }): number {
  if (a.overall === null || b.overall === null) {
    if (a.overall !== b.overall) return a.overall === null ? 1 : -1;
    return a.name.localeCompare(b.name);
  }
  return a.overall - b.overall || a.name.localeCompare(b.name);
}

/** Whether a warning on `warnedOn` is too fresh to send another today (both YYYY-MM-DD). */
export function warnedLately(warnedOn: string | null, today: string, days: number): boolean {
  if (!warnedOn) return false;
  const gap = (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${warnedOn}T00:00:00Z`)) / 86_400_000;
  return gap < days;
}

/** The addresses a warning goes to: the student's, and the parent's when it is another one. */
export function warningAddresses(x: { studentEmail: string | null; parentEmail: string | null }, toParents: boolean) {
  const student = x.studentEmail?.trim() || null;
  const parent = x.parentEmail?.trim() || null;
  return { student, parent: toParents && parent && parent.toLowerCase() !== student?.toLowerCase() ? parent : null };
}
