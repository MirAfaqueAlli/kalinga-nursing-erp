/**
 * Staff attendance: what a day counts as, and the monthly figures (pure; no
 * database access). Unit-tested in __tests__/staff-attendance-rules.test.ts.
 */

import { isValidIsoDate } from "./leave-rules";

export const ATTENDANCE_MARKS = [
  { code: "present", label: "Present", short: "P" },
  { code: "half_day", label: "Half day", short: "H" },
  { code: "on_duty", label: "On duty", short: "D" },
  { code: "leave", label: "Leave", short: "L" },
  { code: "absent", label: "Absent", short: "A" },
] as const;
export type AttendanceMark = (typeof ATTENDANCE_MARKS)[number]["code"];

/** Kept when a mark is taken away: the row stays, but the day counts as not marked. */
export const CLEARED_MARK = "none";

const MARK_CODES: ReadonlySet<string> = new Set(ATTENDANCE_MARKS.map((m) => m.code));

export function readMark(raw: unknown): AttendanceMark | null {
  return typeof raw === "string" && MARK_CODES.has(raw) ? (raw as AttendanceMark) : null;
}

export function markLabel(raw: string | null | undefined): string {
  return ATTENDANCE_MARKS.find((m) => m.code === raw)?.label ?? "Not marked";
}

export const OWN_MARK = "Your own attendance is marked by somebody else.";

/** Nobody marks themselves; the admin login may mark anyone. */
export function isOwnMark(marker: { userId: number; isSuper: boolean }, staffUserId: number | null): boolean {
  return !marker.isSuper && staffUserId !== null && staffUserId === marker.userId;
}

/** Marks with a time in and out. */
export function hasTimes(mark: AttendanceMark | null): boolean {
  return mark === "present" || mark === "half_day" || mark === "on_duty";
}

/** "full" or "half" approved leave on a day. */
export type DayLeave = "full" | "half" | null;

/**
 * What a day not yet marked starts as in the register. Nobody starts as present
 * on a Sunday or holiday, and nobody on approved leave starts as present at all.
 */
export function startingMark(p: { leave: DayLeave; dayOff: boolean }): AttendanceMark | null {
  if (p.dayOff) return null;
  if (p.leave === "full") return "leave";
  return p.leave === "half" ? "half_day" : "present";
}

/** Why the register of a date can't be opened for marking, or null. */
export function workDateError(date: string, today: string): string | null {
  if (!isValidIsoDate(date) || date < "2000-01-01") return "Choose a date.";
  if (date > today) return "Attendance can't be marked before the day.";
  return null;
}

/** Empty, or a time of day as HH:MM. */
export function readTime(raw: unknown): string | null | undefined {
  const v = typeof raw === "string" ? raw.trim() : "";
  if (!v) return null;
  return /^([01]\d|2[0-3]):[0-5]\d(:00)?$/.test(v) ? v.slice(0, 5) : undefined;
}

export function timesError(inTime: string | null, outTime: string | null): string | null {
  if (inTime && outTime && outTime <= inTime) return "the time out must be after the time in";
  if (outTime && !inTime) return "the time in is missing";
  return null;
}

export type DayResult = AttendanceMark | "off" | "unmarked";

/**
 * What a day counts as. Approved leave wins over "absent" and over no mark
 * (leave is often approved after the register was filled in); anyone marked as
 * working counts as working, even on a holiday.
 */
export function dayResult(p: { mark: AttendanceMark | null; leave: DayLeave; dayOff: boolean }): DayResult {
  if (hasTimes(p.mark)) return p.mark!;
  if (p.dayOff) return "off";
  if (p.leave === "full") return "leave";
  return p.mark ?? "unmarked";
}

export type AttendanceDay = {
  date: string;
  mark: AttendanceMark | null;
  leave: DayLeave;
  dayOff: boolean;
};

export type AttendanceSummary = {
  workingDays: number;
  present: number;
  halfDay: number;
  onDuty: number;
  leave: number;
  absent: number;
  unmarked: number;
  /** Sundays and holidays worked (a half day is 0.5), e.g. for compensatory days off. */
  extra: number;
  /** Marked as leave with no approved leave behind it. */
  noRequest: number;
  /** Days worked: present, on duty, half of the half days, and the extra ones. */
  worked: number;
};

/** A person's figures over the days given (leave out days still to come or before they joined). */
export function summariseAttendance(days: readonly AttendanceDay[]): AttendanceSummary {
  const s: AttendanceSummary = {
    workingDays: 0,
    present: 0,
    halfDay: 0,
    onDuty: 0,
    leave: 0,
    absent: 0,
    unmarked: 0,
    extra: 0,
    noRequest: 0,
    worked: 0,
  };
  for (const d of days) {
    const r = dayResult(d);
    if (d.dayOff) {
      if (r !== "off") s.extra += r === "half_day" ? 0.5 : 1;
      continue;
    }
    s.workingDays += 1;
    if (r === "present") s.present += 1;
    else if (r === "half_day") s.halfDay += 1;
    else if (r === "on_duty") s.onDuty += 1;
    else if (r === "absent") s.absent += 1;
    else if (r === "unmarked") s.unmarked += 1;
    else if (r === "leave") {
      s.leave += 1;
      if (d.leave === null) s.noRequest += 1;
    }
  }
  s.worked = s.present + s.onDuty + s.halfDay * 0.5 + s.extra;
  return s;
}

/** A month as "YYYY-MM", not after `today`'s; anything else is `today`'s month. */
export function readMonth(raw: unknown, today: string): string {
  const now = today.slice(0, 7);
  return typeof raw === "string" && /^20\d{2}-(0[1-9]|1[0-2])$/.test(raw) && raw <= now ? raw : now;
}

export function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7);
}

export function shiftDate(date: string, by: number): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + by)).toISOString().slice(0, 10);
}

export function monthName(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(Date.UTC(y, m - 1, 1)),
  );
}
