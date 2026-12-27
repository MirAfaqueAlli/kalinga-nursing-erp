/**
 * Pure rules for the mandatory final-year internship record (no database
 * access). Hours done come from C16 duty attendance on rotations for the
 * internship course; this module only compares them with what is required.
 *
 *   active ─complete (hours met)─▶ completed (certificate number issued)
 *   active ─extend (later end date, reason)─▶ active
 *   active ─discontinue (reason)─▶ discontinued
 *
 * Unit-tested in __tests__/internship-rules.test.ts.
 */

export const INTERNSHIP_STATUSES = ["active", "completed", "discontinued"] as const;
export type InternshipStatus = (typeof INTERNSHIP_STATUSES)[number];

export type InternshipSubject = { ccId: number; code: string; title: string; programmeId: number; yearNo: number; hours: number };

/**
 * A course's internship can be one subject, or one for each clinical area (GNM: medical surgical,
 * community…). Either way a student does one internship: the subjects of a year are taken together.
 * The first one stands for all of them in a student's record.
 */
export function groupInternships<T extends InternshipSubject>(subjects: readonly T[]): Array<T & { ccIds: number[] }> {
  const groups = new Map<string, T[]>();
  for (const s of subjects) {
    const key = `${s.programmeId}:${s.yearNo}`;
    groups.set(key, [...(groups.get(key) ?? []), s]);
  }
  return [...groups.values()].map((list) => ({
    ...list[0],
    ...(list.length > 1 ? { code: `${list[0].code} to ${list[list.length - 1].code}`, title: "Integrated Supervised Internship" } : {}),
    hours: list.reduce((n, s) => n + s.hours, 0),
    ccIds: list.map((s) => s.ccId),
  }));
}

export type InternshipPhase = "upcoming" | "ongoing" | "overdue" | "completed" | "discontinued";

export const INTERNSHIP_PHASE_LABELS: Record<InternshipPhase, string> = {
  upcoming: "Starts later",
  ongoing: "In progress",
  overdue: "Past end date",
  completed: "Completed",
  discontinued: "Discontinued",
};

export function internshipPhase(i: { status: string; startDate: string; endDate: string }, todayIso: string): InternshipPhase {
  if (i.status === "completed") return "completed";
  if (i.status === "discontinued") return "discontinued";
  if (todayIso < i.startDate) return "upcoming";
  if (todayIso > i.endDate) return "overdue";
  return "ongoing";
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;

export function internshipDetailsError(d: { startDate: string; endDate: string; hoursRequired: number }): string | null {
  if (!ISO.test(d.startDate) || !ISO.test(d.endDate)) return "Enter the start and end dates.";
  if (d.endDate <= d.startDate) return "The internship must end after it starts.";
  const days = (Date.parse(d.endDate) - Date.parse(d.startDate)) / 86_400_000;
  if (days > 730) return "An internship period cannot be longer than two years.";
  if (!Number.isInteger(d.hoursRequired) || d.hoursRequired < 1 || d.hoursRequired > 5000) {
    return "Required hours must be a whole number from 1 to 5000.";
  }
  return null;
}

export function hoursProgress(done: number, required: number): { done: number; required: number; percent: number; remaining: number } {
  const d = Math.max(0, Math.round(done * 100) / 100);
  const percent = required > 0 ? Math.min(100, Math.round((d / required) * 1000) / 10) : 0;
  return { done: d, required, percent, remaining: Math.max(0, Math.round((required - d) * 100) / 100) };
}

export function completeError(input: {
  status: string;
  startDate: string;
  hoursDone: number;
  hoursRequired: number;
  performanceCode: string | null;
  todayIso: string;
}): string | null {
  if (input.status !== "active") return "Only an internship in progress can be completed.";
  if (input.todayIso < input.startDate) return "The internship has not started yet.";
  const remaining = hoursProgress(input.hoursDone, input.hoursRequired).remaining;
  if (remaining > 0) return `${remaining} duty hours are still to be completed.`;
  if (!input.performanceCode) return "Choose the overall performance.";
  return null;
}

export function extendError(input: { status: string; endDate: string; newEndDate: string; reason: string }): string | null {
  if (input.status !== "active") return "Only an internship in progress can be extended.";
  if (!ISO.test(input.newEndDate)) return "Enter the new end date.";
  if (input.newEndDate <= input.endDate) return "The new end date must be after the current one.";
  const reason = input.reason.trim();
  if (reason.length < 10) return "Give the reason for the extension (at least 10 characters).";
  if (reason.length > 500) return "Keep the reason to 500 characters.";
  return null;
}

export function discontinueError(input: { status: string; reason: string }): string | null {
  if (input.status !== "active") return "Only an internship in progress can be discontinued.";
  const reason = input.reason.trim();
  if (reason.length < 10) return "Give the reason (at least 10 characters).";
  if (reason.length > 500) return "Keep the reason to 500 characters.";
  return null;
}

/** An internship belongs to the year in which the programme places its internship course. */
export function internshipYearError(
  course: { programmeId: number; yearNo: number; code: string },
  enrollment: { programmeId: number; yearNo: number },
): string | null {
  if (course.programmeId !== enrollment.programmeId) return `${course.code} is not part of this student's programme.`;
  if (course.yearNo !== enrollment.yearNo) {
    return `${course.code} is a year ${course.yearNo} course; this enrollment is in year ${enrollment.yearNo}.`;
  }
  return null;
}
