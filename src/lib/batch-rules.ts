/**
 * Batch rules shared by Admissions → Batches and College Structure.
 * Pure, so they can be unit tested.
 */

export type BatchKey = {
  batchId: number;
  programmeId: number;
  startYear: number;
  name: string;
  isActive: boolean;
};

/**
 * A programme has one batch per starting year. Returns why a batch with these
 * details can't be saved (created, edited or reopened), or null.
 */
export function duplicateBatchProblem(
  existing: readonly BatchKey[],
  input: { programmeId: number; startYear: number; batchId?: number; reopening?: boolean },
): string | null {
  const clash = existing.find(
    (b) =>
      b.batchId !== input.batchId &&
      b.programmeId === input.programmeId &&
      b.startYear === input.startYear &&
      // When reopening, only another open batch is a problem.
      (!input.reopening || b.isActive),
  );
  if (!clash) return null;
  if (input.reopening) {
    return `“${clash.name}” is already open for ${input.startYear}. A programme has one batch per starting year.`;
  }
  return clash.isActive
    ? `This programme already has a batch starting in ${input.startYear}: “${clash.name}”.`
    : `A closed batch starting in ${input.startYear} already exists (“${clash.name}”). Reopen it instead of creating another.`;
}

/**
 * Which year of the course a batch is in during an academic year that starts
 * in `ayStartYear`: 1 in its first year. "not_started" before it begins and
 * "finished" after its last year.
 */
export function batchYearOfStudy(
  batchStartYear: number,
  ayStartYear: number | null,
  durationYears: number,
): number | "not_started" | "finished" | null {
  if (ayStartYear == null || !Number.isFinite(batchStartYear)) return null;
  const n = ayStartYear - batchStartYear + 1;
  if (n < 1) return "not_started";
  if (durationYears > 0 && n > durationYears) return "finished";
  return n;
}

/**
 * Where a batch stands. Nobody sets this: it follows from the course length,
 * the college year and the students still in it.
 *   current     - the course is running, or starts later
 *   course_over - the last year has ended, but some students are not completed yet
 *   passed_out  - the course is over and nobody is left: records only, no new work
 *   off         - switched off by hand, for a batch made by mistake
 */
export type BatchState = "current" | "course_over" | "passed_out" | "off";

export function batchState(p: {
  isActive: boolean;
  startYear: number;
  durationYears: number;
  /** Students still studying in it. */
  students: number;
  /** The current academic year. */
  year: { startDate: string | null; endDate: string | null } | null;
  today: string;
}): BatchState {
  if (!p.isActive) return "off";
  if (!p.year?.startDate) return "current";
  // When the year has ended and the next one isn't made current yet, last years are over already.
  const ended = !!p.year.endDate && p.year.endDate < p.today;
  const ayStart = Number(p.year.startDate.slice(0, 4)) + (ended ? 1 : 0);
  if (batchYearOfStudy(p.startYear, ayStart, p.durationYears) !== "finished") return "current";
  return p.students > 0 ? "course_over" : "passed_out";
}

/** Whether there are students to do something for: exams, notices, hospital duty. */
export const isOpenBatch = (state: BatchState | undefined) => state === "current" || state === "course_over";

export function ordinalYear(n: number): string {
  const suffix = n % 10 === 1 && n % 100 !== 11 ? "st" : n % 10 === 2 && n % 100 !== 12 ? "nd" : n % 10 === 3 && n % 100 !== 13 ? "rd" : "th";
  return `${n}${suffix} year`;
}

/** The batch's name, with its years added only if the name doesn't already show them. */
export function batchDisplayName(b: { name: string; startYear: number; endYear: number }): string {
  const hasYears = b.name.includes(String(b.startYear)) && b.name.includes(String(b.endYear));
  return hasYears ? b.name : `${b.name} (${b.startYear}–${b.endYear})`;
}

/** "1st Year": the year of study of most of these students. */
export function titleYear(years: Array<number | null>): string | null {
  const count = new Map<number, number>();
  for (const y of years) if (y) count.set(y, (count.get(y) ?? 0) + 1);
  const [most] = [...count].sort((a, b) => b[1] - a[1]);
  return most ? ordinalYear(most[0]).replace("year", "Year") : null;
}
