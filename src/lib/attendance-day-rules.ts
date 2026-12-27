/**
 * Class attendance by day (pure): what a mark means, which classes nobody took
 * attendance for, how long a student has been away, and a day in the monthly register.
 */
import { doesStatusCountAsPresent, HOSPITAL_DUTY } from "@/lib/attendance-rules";
import { addDaysIso, effectiveValidity, getIsoDayOfWeek, timesOverlap, timeToMinutes } from "@/lib/timetable-rules";

export const ABSENT_DAYS_SETTING = "attendance.absent_days_alert";
export const DEFAULT_ABSENT_DAYS = 3;

/** Every status the college uses comes down to one of these. "present" includes late. */
export type Mark = "present" | "on_duty" | "hospital_duty" | "leave" | "absent";

export function markOf(statusCode: string, extra?: Record<string, unknown> | null): Mark {
  const code = statusCode.trim().toLowerCase();
  if (code === HOSPITAL_DUTY) return HOSPITAL_DUTY;
  if (code === "leave" || extra?.is_leave === true) return "leave";
  if (code === "on_duty" || extra?.is_on_duty === true) return "on_duty";
  return doesStatusCountAsPresent({ statusCode: code, statusExtra: extra, countLeaveAsPresent: false }) ? "present" : "absent";
}

/** Approved leave on the day: "on_duty" when the leave type is an on-duty one. */
export type LeaveMark = "leave" | "on_duty";
/** Why a student is not in class: approved leave, else hospital duty. */
export type AwayMark = LeaveMark | "hospital_duty";

/**
 * What a student starts with before the teacher marks anyone. The fingerprint
 * check at the start of the day (planned) tells who came to college, not who sat
 * in this class: show it beside the name, but don't change the mark with it.
 */
export function startingMark(p: {
  leave: LeaveMark | null;
  /** The mark of hospital duty when they are on it that day (`hospitalDutyCode`). */
  hospital: AwayMark | null;
  /** Kept out by a discipline case that day. */
  suspended?: boolean;
}): "present" | "absent" | AwayMark {
  return p.leave ?? p.hospital ?? (p.suspended ? "absent" : "present");
}

/**
 * The mark to save. Leave comes only from approved leave: someone on leave is
 * never "absent", and "leave" without it is refused (null) unless it was saved before.
 * Hospital duty likewise comes only from a hospital posting: it takes the class out of the
 * percentage, so nobody may give it freely.
 */
export function settleMark(p: {
  code: string;
  mark: Mark;
  leave: LeaveMark | null;
  onHospitalDuty: boolean;
  /** The mark saved before; null: none. */
  was: Mark | null;
}): string | null {
  if (p.leave && (p.code === "absent" || p.mark === "leave")) return p.leave;
  if (p.mark === "leave" && p.was !== "leave") return null;
  if (p.mark === "hospital_duty" && !p.onHospitalDuty && p.was !== "hospital_duty") return null;
  return p.code;
}

/** What saved marks become when leave for that day is approved or cancelled later; null: stays. */
export function markAfterLeave(p: {
  mark: Mark;
  leave: LeaveMark;
  approved: boolean;
  /** Another approved leave, or hospital duty, on that day. */
  other: AwayMark | null;
}): "absent" | AwayMark | null {
  if (p.approved) return p.mark === "absent" ? p.leave : null;
  if (p.mark !== p.leave) return null;
  const next = p.other ?? "absent";
  return next === p.mark ? null : next;
}

export type MarkCount = { there: number; onDuty: number; late: number; absent: number; onLeave: number; atHospital: number };

/** "36 present (2 on duty, 1 late), 5 absent, 1 on leave, 20 on hospital duty" */
export function countText(n: MarkCount): string {
  const part = [n.onDuty > 0 ? `${n.onDuty} on duty` : null, n.late > 0 ? `${n.late} late` : null].filter(Boolean).join(", ");
  return [
    `${n.there} present${part ? ` (${part})` : ""}`,
    `${n.absent} absent`,
    n.onLeave > 0 ? `${n.onLeave} on leave` : null,
    n.atHospital > 0 ? `${n.atHospital} on hospital duty` : null,
  ]
    .filter(Boolean)
    .join(", ");
}

/** Whole days between two days (later minus earlier). */
export const daysAfter = (later: string, earlier: string) =>
  Math.round((Date.parse(`${later}T00:00:00Z`) - Date.parse(`${earlier}T00:00:00Z`)) / 86_400_000);

export const classKey = (slotId: number, date: string) => `${slotId}|${date}`;

export type PlannedClass = {
  slotId: number;
  batchId: number;
  dayOfWeek: number;
  validFrom: string | null;
  validTo: string | null;
  ayStart: string | null;
  ayEnd: string | null;
  /** The day it was put on the timetable; it can't have been missed before that. */
  addedOn: string;
};

/** The classes up to `until` that were held as far as the ERP knows and have no attendance; latest day first. */
export function classesNotTaken<T extends PlannedClass>(p: {
  classes: readonly T[];
  until: string;
  /** No classes that day for the batch or section of this class. */
  isOff: (date: string, item: T) => boolean;
  /** `classKey` of those taken, and of those called off. */
  settled: ReadonlySet<string>;
}): Array<{ date: string; item: T }> {
  const out: Array<{ date: string; item: T }> = [];
  for (const x of p.classes) {
    const span = effectiveValidity(x.validFrom, x.validTo, x.ayStart, x.ayEnd);
    const from = span.validFrom && span.validFrom > x.addedOn ? span.validFrom : x.addedOn;
    const to = span.validTo && span.validTo < p.until ? span.validTo : p.until;
    let date = addDaysIso(from, (x.dayOfWeek - getIsoDayOfWeek(from) + 7) % 7);
    for (; date <= to; date = addDaysIso(date, 7)) {
      if (!p.settled.has(classKey(x.slotId, date)) && !p.isOff(date, x)) out.push({ date, item: x });
    }
  }
  return out.sort((a, b) => b.date.localeCompare(a.date));
}

/**
 * The days in a row a student was absent from every class, up to the last day
 * with attendance. A day with approved leave, or only hospital duty, is not an absence and ends the run.
 */
export function absentRun(
  days: ReadonlyMap<string, readonly Mark[]>,
  onLeave: (date: string) => boolean = () => false,
): { days: number; since: string } | null {
  let count = 0;
  let since = "";
  for (const date of [...days.keys()].sort().reverse()) {
    const marks = days.get(date)!;
    if (marks.length === 0) continue;
    const own = marks.filter((m) => m !== "hospital_duty");
    if (onLeave(date) || own.length === 0 || !own.every((m) => m === "absent")) break;
    count += 1;
    since = date;
  }
  return count > 0 ? { days: count, since } : null;
}

export type RegisterCell = { text: string; tone: "present" | "absent" | "leave" | "some" };

/**
 * One student's day in the monthly register: P, A, L, D, H (hospital duty), or "3/5" when it
 * differs between classes. Classes missed for hospital duty don't count among the five.
 */
export function registerCell(all: readonly Mark[]): RegisterCell | null {
  if (all.length === 0) return null;
  const marks = all.filter((m) => m !== "hospital_duty");
  if (marks.length === 0) return { text: "H", tone: "leave" };
  const n = (m: Mark) => marks.filter((x) => x === m).length;
  if (n("on_duty") === marks.length) return { text: "D", tone: "present" };
  const there = n("present") + n("on_duty");
  if (there === marks.length) return { text: "P", tone: "present" };
  if (n("absent") === marks.length) return { text: "A", tone: "absent" };
  if (n("leave") === marks.length) return { text: "L", tone: "leave" };
  return { text: `${there}/${marks.length}`, tone: "some" };
}

/** What is wrong with the times of an extra class, or null. */
export function timesProblem(start: string | null | undefined, end: string | null | undefined): string | null {
  const ok = (t: string | null | undefined): t is string => !!t && /^([01]\d|2[0-3]):[0-5]\d(:\d\d)?$/.test(t);
  if (!ok(start) || !ok(end)) return "Enter when the class started and ended.";
  return timeToMinutes(end) <= timeToMinutes(start) ? "The class must end after it starts." : null;
}

export type TimedClass = { sectionId: number | null; startTime: string | null; endTime: string | null };

/** The first class held at the same time for the same students (a class without a section is for the whole batch). */
export function sameTimeClass<T extends TimedClass>(x: TimedClass, others: readonly T[]): T | null {
  if (!x.startTime || !x.endTime) return null;
  return (
    others.find(
      (o) =>
        (o.sectionId === null || x.sectionId === null || o.sectionId === x.sectionId) &&
        !!o.startTime &&
        !!o.endTime &&
        timesOverlap(x.startTime!, x.endTime!, o.startTime, o.endTime),
    ) ?? null
  );
}

/** The timetable of that day has classes, but none on this weekday. Without a timetable nothing is known. */
export function weekdayWithoutClass(
  date: string,
  weekday: number,
  slots: { dayOfWeek: number; validFrom: string | null; validTo: string | null }[],
): boolean {
  const valid = slots.filter((x) => (!x.validFrom || x.validFrom <= date) && (!x.validTo || x.validTo >= date));
  return valid.length > 0 && !valid.some((x) => x.dayOfWeek === weekday);
}

/** How many students were absent from every class of theirs among these (leave is not absence). */
export function countAbsentAllDay(
  classes: ReadonlyArray<{ there: readonly number[]; away: ReadonlyArray<{ enrollmentId: number; mark: "absent" | "leave" }> }>,
): number {
  const absent = new Set<number>();
  const excused = new Set<number>();
  for (const x of classes) {
    for (const id of x.there) excused.add(id);
    for (const y of x.away) (y.mark === "absent" ? absent : excused).add(y.enrollmentId);
  }
  return [...absent].filter((id) => !excused.has(id)).length;
}
