/** Pure rules for the Academics overview: how each batch stands, and its classes today. */
import { classState, dayInYear, isExtraClass } from "@/lib/timetable-grid-rules";
import { teacherStatus } from "@/lib/subject-rules";
import { addDaysIso, timeToMinutes } from "@/lib/timetable-rules";

type Year = { startDate: string | null; endDate: string | null };

/** Clinical hours come from hospital postings, so only these need classes on the timetable. */
const CLASS_PARTS = ["theory", "practical"];

/** Whether a subject belongs on the timetable. Without hours in the Curriculum it does. */
export function needsClasses(hours: ReadonlyMap<string, number>): boolean {
  return hours.size === 0 || CLASS_PARTS.some((part) => (hours.get(part) ?? 0) > 0);
}

export type OverviewSubject = {
  offeringId: number;
  batchId: number;
  isActive: boolean;
  hours: ReadonlyMap<string, number>;
  teachers: ReadonlyArray<{ role: string | null; status: string }>;
};

export type OverviewClass = {
  offeringId: number;
  batchId: number;
  staffId: number | null;
  staffLeft: boolean;
  /** Code of the kind of class; "free" is a free period. */
  kind: string | null;
  validFrom: string | null;
  validTo: string | null;
};

export type BatchStanding = {
  subjects: number;
  /** Subjects with a part nobody teaches yet. */
  teachersMissing: number;
  /** Classes in a normal week. */
  weekly: number;
  /** Nothing on the timetable yet, also not for later, though there are subjects that need classes. */
  noTimetable: boolean;
  /** Subjects that need classes and have none on the timetable. */
  withoutClasses: number;
  /** Classes of the week without a teacher, or whose teacher left. */
  withoutTeacher: number;
};

/** The week as the Timetable page shows it: from tomorrow, so a changed class counts once. */
export function batchStanding(p: {
  batchId: number;
  subjects: readonly OverviewSubject[];
  classes: readonly OverviewClass[];
  /** Parts of a subject in use (theory, practical, clinical). */
  parts: readonly string[];
  year: Year;
  today: string;
}): BatchStanding {
  const day = dayInYear(addDaysIso(p.today, 1), p.year);
  const subjects = p.subjects.filter((x) => x.batchId === p.batchId && x.isActive);
  const week = p.classes.filter(
    (x) => x.batchId === p.batchId && x.kind !== "free" && !isExtraClass(x) && classState(x, p.year, day) !== "over",
  );
  const planned = new Set(week.map((x) => x.offeringId));
  const withoutClasses = subjects.filter((x) => needsClasses(x.hours) && !planned.has(x.offeringId)).length;
  return {
    subjects: subjects.length,
    teachersMissing: subjects.filter((x) => teacherStatus(x.hours, x.teachers, p.parts).missing.length > 0).length,
    weekly: week.filter((x) => classState(x, p.year, day) === "now").length,
    noTimetable: week.length === 0 && withoutClasses > 0,
    withoutClasses,
    withoutTeacher: week.filter((x) => x.staffId === null || x.staffLeft).length,
  };
}

// ---- Today -------------------------------------------------------------------------

export type ClassToday = {
  batchId: number;
  startTime: string;
  endTime: string;
  needsCover: boolean;
  isNotHeld: boolean;
  /** No teacher at all, or one who left and nobody took the class. */
  noTeacher: boolean;
  attendanceTaken: boolean;
};

const startsBy = (x: { startTime: string }, time: string) => x.startTime.slice(0, 5) <= time;
const endsBy = (x: { endTime: string }, time: string) => x.endTime.slice(0, 5) <= time;

/** `time` is "HH:MM". A class begins at its first minute and is over at its last. */
export function whenIs(x: { startTime: string; endTime: string }, time: string): "over" | "now" | "later" {
  return endsBy(x, time) ? "over" : startsBy(x, time) ? "now" : "later";
}

export type BatchDay<T> = {
  batchId: number;
  classes: T[];
  /** Classes that take place (not "not held"). */
  held: number;
  now: T[];
  /** The classes that start next; several when sections have their own. */
  next: T[];
  /** Still to come or on now, and something is missing. */
  toCover: number;
  withoutTeacher: number;
  notHeld: number;
  /** Over, and nobody took attendance. */
  withoutAttendance: number;
};

/** Today's classes batch by batch, in the order of `batchIds`; batches missing there come last. */
export function batchDays<T extends ClassToday>(classes: readonly T[], batchIds: readonly number[], time: string): BatchDay<T>[] {
  const ids = [...new Set([...batchIds, ...classes.map((x) => x.batchId)])];
  return ids.flatMap((batchId) => {
    const mine = classes
      .filter((x) => x.batchId === batchId)
      .sort((a, b) => a.startTime.localeCompare(b.startTime) || a.endTime.localeCompare(b.endTime));
    if (mine.length === 0) return [];
    const held = mine.filter((x) => !x.isNotHeld);
    const later = held.filter((x) => whenIs(x, time) === "later");
    const open = held.filter((x) => whenIs(x, time) !== "over");
    return [
      {
        batchId,
        classes: mine,
        held: held.length,
        now: held.filter((x) => whenIs(x, time) === "now"),
        next: later.filter((x) => x.startTime === later[0].startTime),
        toCover: open.filter((x) => x.needsCover).length,
        withoutTeacher: open.filter((x) => x.noTeacher && !x.needsCover).length,
        notHeld: mine.length - held.length,
        withoutAttendance: held.filter((x) => whenIs(x, time) === "over" && !x.attendanceTaken).length,
      },
    ];
  });
}

/** Minutes until a class next begins or ends, or the day does: when the page must be read again. */
export function minutesToChange(classes: ReadonlyArray<{ startTime: string; endTime: string }>, time: string): number {
  const now = timeToMinutes(time);
  const times = classes.flatMap((x) => [timeToMinutes(x.startTime), timeToMinutes(x.endTime)]).filter((t) => t > now);
  return Math.min(...times, 24 * 60) - now;
}
