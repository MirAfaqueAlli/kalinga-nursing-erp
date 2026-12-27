// Year-end promotion rules. Pure: no database access.
//
// Each active student of a batch gets one decision for the year:
//   promote  - a new enrollment in the next academic year, one year up
//   detain   - a new enrollment in the next academic year, same year again
//   complete - final year only: the course is finished, no new enrollment
//   hold     - decide later: nothing changes
// A student without a decision is held, never promoted by default.

export const PROMOTION_DECISIONS = ["promote", "detain", "complete", "hold"] as const;
export type PromotionDecision = (typeof PROMOTION_DECISIONS)[number];

export function parsePromotionDecision(raw: unknown): PromotionDecision {
  return PROMOTION_DECISIONS.find((d) => d === raw) ?? "hold";
}

export type AcademicYearSpan = { ayId: number; label: string; startDate: string | null };

/** The academic year that starts soonest after `fromAyId`, or null when none is set up. */
export function nextAcademicYear<T extends AcademicYearSpan>(years: readonly T[], fromAyId: number): T | null {
  const start = years.find((y) => y.ayId === fromAyId)?.startDate;
  if (!start) return null;
  return (
    years
      .filter((y) => y.startDate != null && y.startDate > start)
      .sort((a, b) => (a.startDate! < b.startDate! ? -1 : 1))[0] ?? null
  );
}

export function isFinalYear(yearNo: number, durationYears: number): boolean {
  return durationYears > 0 && yearNo >= durationYears;
}

/** Decisions that make sense for a student in this year of the course. */
export function allowedDecisions(yearNo: number, durationYears: number): PromotionDecision[] {
  if (durationYears <= 0) return ["hold"];
  return isFinalYear(yearNo, durationYears) ? ["complete", "detain", "hold"] : ["promote", "detain", "hold"];
}

export function decisionError(params: {
  decision: PromotionDecision;
  yearNo: number;
  durationYears: number;
  hasNextYear: boolean;
}): string | null {
  const { decision, yearNo, durationYears, hasNextYear } = params;
  if (decision === "hold") return null;
  if (durationYears <= 0) return "Set the programme's duration in years first (Core → Programmes).";
  if (decision === "promote" && isFinalYear(yearNo, durationYears)) {
    return `Year ${yearNo} is the final year of this ${durationYears}-year course. Choose "Complete course" or "Detain".`;
  }
  if (decision === "complete" && !isFinalYear(yearNo, durationYears)) {
    return `Only final-year students can complete the course; this student is in Year ${yearNo} of ${durationYears}.`;
  }
  if (decision !== "complete" && !hasNextYear) {
    return "Add the next academic year first (Core → Academic Years).";
  }
  return null;
}

export const PROMOTION_PROBLEMS = {
  not_passed: "No passed result",
  attendance_short: "Short attendance",
  fees_unpaid: "Unpaid fees",
} as const;
export type PromotionProblem = keyof typeof PROMOTION_PROBLEMS;

/** What a person should look at before the student moves on. None = the student is ready. */
export function promotionProblems(s: {
  resultStatus: "pass" | "fail" | "incomplete";
  attendanceShort: boolean;
  totalDue: number;
}): PromotionProblem[] {
  const out: PromotionProblem[] = [];
  if (s.resultStatus !== "pass") out.push("not_passed");
  if (s.attendanceShort) out.push("attendance_short");
  if (s.totalDue > 0) out.push("fees_unpaid");
  return out;
}

/** The pre-selected decision: only a student without problems moves on; anyone else waits for a person. */
export function suggestedDecision(params: {
  problems: readonly PromotionProblem[];
  yearNo: number;
  durationYears: number;
  hasNextYear: boolean;
}): PromotionDecision {
  if (params.problems.length > 0) return "hold";
  const decision = isFinalYear(params.yearNo, params.durationYears) ? "complete" : "promote";
  return decisionError({ ...params, decision }) ? "hold" : decision;
}

/**
 * A section may not be filled beyond its capacity (0 = unlimited). A section
 * that was already over capacity may keep its students but not gain any.
 */
export function sectionOverfilled(params: { capacity: number; before: number; after: number }): boolean {
  return params.capacity > 0 && params.after > params.capacity && params.after > params.before;
}

/** Students with one of these statuses have left; they cannot be moved to another year. */
const LEFT_STATUSES = ["dropped", "passed_out", "alumni"];

export function hasLeftCollege(studentStatus: string): boolean {
  return LEFT_STATUSES.includes(studentStatus);
}

/**
 * What a change of student status means for the student's enrollment: leaving
 * closes the current year (so they are off the registers), coming back reopens
 * the year that was closed. Null = the enrollment stays as it is.
 */
export function enrollmentChangeFor(from: string, to: string): { close: "dropped" | "passed_out" } | "reopen" | null {
  if (from === to) return null;
  if (to === "dropped" || to === "passed_out") return { close: to };
  if (to !== "alumni" && hasLeftCollege(from)) return "reopen";
  return null;
}

export function promotionSummary(counts: {
  promoted: number;
  detained: number;
  completed: number;
  held: number;
  skipped: number;
}): string {
  const parts = [`Promoted ${counts.promoted}`, `detained ${counts.detained}`];
  if (counts.completed > 0) parts.push(`completed the course ${counts.completed}`);
  let text = `${parts.join(", ")}.`;
  if (counts.held > 0) text += ` ${counts.held} left for later.`;
  if (counts.skipped > 0) text += ` ${counts.skipped} skipped: already enrolled in the next academic year.`;
  return text;
}
