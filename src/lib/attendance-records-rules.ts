/**
 * Attendance records (pure): finding a student, how many more classes bring a subject back to
 * the minimum, attendance by month, and which marks one saved class may be changed to.
 */
import type { LeaveMark, Mark } from "@/lib/attendance-day-rules";
import { computeAttendanceStats, isNotCounted, type AttendanceEntryInput, type AttendanceStatsBucket } from "@/lib/attendance-rules";

/** The words of a search, all of which must be in the name or one of the numbers. */
export function findsStudent(search: string, x: { name: string; numbers: ReadonlyArray<string | null> }): boolean {
  const own = [x.name, ...x.numbers].filter(Boolean).join(" ").toLowerCase();
  return search
    .toLowerCase()
    .split(/\s+/)
    .every((word) => own.includes(word));
}

/**
 * How many classes in a row must be attended to reach the minimum, taking them to be as long
 * as those held so far. 0: already there; null: can't be reached (a minimum of 100%).
 */
export function classesNeeded(x: Pick<AttendanceStatsBucket, "classesHeld" | "hoursHeld" | "hoursAttended">, least: number): number | null {
  if (x.classesHeld === 0 || x.hoursHeld <= 0) return 0;
  const share = least / 100;
  const missing = share * x.hoursHeld - x.hoursAttended;
  if (missing <= 1e-9) return 0;
  if (share >= 1) return null;
  const length = x.hoursHeld / x.classesHeld;
  return Math.ceil(missing / ((1 - share) * length) - 1e-9);
}

export type SubjectParts = { theory: AttendanceStatsBucket; practical: AttendanceStatsBucket };
export type PartNeeded = { part: "theory" | "practical" | null; classes: number | null };

/** What is still needed in the parts of a subject that are low; the part is named when there are both. */
export function neededIn(x: SubjectParts, min: { theory: number; practical: number }): PartNeeded[] {
  const both = x.theory.classesHeld > 0 && x.practical.classesHeld > 0;
  return (["theory", "practical"] as const).flatMap((part) => {
    const own = x[part];
    if (own.percentage === null || own.percentage >= min[part]) return [];
    return [{ part: both ? part : null, classes: classesNeeded(own, min[part]) }];
  });
}

/** "Attend the next 6 classes" */
export function neededText({ part, classes }: PartNeeded): string {
  const kind = part ? `${part} ` : "";
  if (classes === null) return `Can't reach the minimum any more${part ? ` in ${part}` : ""}`;
  return classes === 1 ? `Attend the next ${kind}class` : `Attend the next ${classes} ${kind}classes`;
}

export type Tone = "low" | "close" | "ok";

/** Red below the minimum, yellow from it up to so many points above, blue from there. */
export function toneOf(percentage: number, least: number, closeMargin: number): Tone {
  if (percentage < least) return "low";
  return percentage < least + closeMargin ? "close" : "ok";
}

export type MarkShare = { classes: number; hours: number };

/** Classes and hours present (also on duty), on leave and absent, for the circle. Not counted: hospital duty. */
export function marksShare(
  classes: ReadonlyArray<{ mark: Mark; durationHours: number; statusExtra?: Record<string, unknown> | null }>,
): Record<"present" | "leave" | "absent", MarkShare> {
  const out = { present: { classes: 0, hours: 0 }, leave: { classes: 0, hours: 0 }, absent: { classes: 0, hours: 0 } };
  for (const x of classes) {
    if (isNotCounted(x.mark, x.statusExtra)) continue;
    const own = out[x.mark === "on_duty" || x.mark === "hospital_duty" ? "present" : x.mark];
    own.classes += 1;
    own.hours += x.durationHours;
  }
  return out;
}

/** The classes of a batch without attendance that this student should have been in. */
export function forStudent<T extends { date: string; sectionId: number | null }>(
  classes: readonly T[],
  student: { sectionId: number | null; joinedOn: string | null },
): T[] {
  return classes.filter(
    (x) => (x.sectionId === null || x.sectionId === student.sectionId) && (!student.joinedOn || student.joinedOn <= x.date),
  );
}

/** Each month with a class (YYYY-MM), earliest first. */
export function monthsOf<T extends AttendanceEntryInput & { date: string }>(
  classes: readonly T[],
  countLeaveAsPresent: boolean,
): Array<{ month: string; held: number; attended: number; percentage: number | null }> {
  const byMonth = new Map<string, T[]>();
  for (const x of classes) {
    const month = x.date.slice(0, 7);
    byMonth.set(month, [...(byMonth.get(month) ?? []), x]);
  }
  return [...byMonth]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, own]) => {
      const s = computeAttendanceStats(own, { countLeaveAsPresent });
      return { month, held: s.classesHeld, attended: s.classesAttended, percentage: s.percentage };
    });
}

export type MarkStatus = { code: string; label: string; mark: Mark; isActive: boolean };

/**
 * What a saved mark may be changed to. Leave comes only from approved leave, hospital duty from a
 * posting on that day, and someone on approved leave can't be made absent.
 */
export function marksToChoose(
  statuses: readonly MarkStatus[],
  current: string,
  leave: LeaveMark | null,
  onHospitalDuty = false,
): MarkStatus[] {
  return statuses.filter((x) => {
    if (x.code === current || !x.isActive) return false;
    if (x.mark === "hospital_duty") return onHospitalDuty;
    if (x.mark === "leave") return leave === "leave";
    return x.mark !== "absent" || leave === null;
  });
}

// ---- Who changed a mark --------------------------------------------------------------

export type MarkStep = {
  sessionId: number;
  action: string;
  oldValue: unknown;
  newValue: unknown;
  by: string;
  date: string;
};
export type MarkChange = { was: string; by: string; date: string; reason: string | null };

/** Marked afresh: what came before belongs to attendance that was removed. */
export const AFRESH = ["attendance.session.create", "attendance.session.reactivate"] as const;

type Saved = { enrollmentId?: unknown; status?: unknown; reason?: unknown; records?: unknown } | null;

function statusIn(value: unknown, enrollmentId: number): string | null {
  const x = value as Saved;
  if (!x || typeof x !== "object") return null;
  const own = Array.isArray(x.records) ? (x.records as Saved[]).find((r) => r?.enrollmentId === enrollmentId) : x;
  return own?.enrollmentId === enrollmentId && typeof own.status === "string" ? own.status : null;
}

/** From the log of the classes (earliest first): each time this student's mark became another one. */
export function markChanges(steps: readonly MarkStep[], enrollmentId: number): Map<number, MarkChange[]> {
  const out = new Map<number, MarkChange[]>();
  for (const x of steps) {
    if ((AFRESH as readonly string[]).includes(x.action)) {
      out.delete(x.sessionId);
      continue;
    }
    const was = statusIn(x.oldValue, enrollmentId);
    const is = statusIn(x.newValue, enrollmentId);
    if (was === null || is === null || was === is) continue;
    const reason = (x.newValue as Saved)?.reason;
    out.set(x.sessionId, [
      ...(out.get(x.sessionId) ?? []),
      { was, by: x.by, date: x.date, reason: typeof reason === "string" && reason ? reason : null },
    ]);
  }
  return out;
}
