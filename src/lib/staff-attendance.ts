import { and, asc, eq, gte, inArray, lte } from "drizzle-orm";

import { db } from "@/db";
import { designation, leaveType, staff, staffAttendance, staffLeave } from "@/db/schema";
import { daysOffBetween } from "@/lib/days-off";
import { STAFF_ATTENDANCE_DEPARTMENT } from "@/lib/department-scope-rules";
import { listIsoDatesBetween, getIsoDayOfWeek } from "@/lib/timetable-rules";
import {
  type AttendanceDay,
  type AttendanceMark,
  type AttendanceSummary,
  dayResult,
  isOwnMark,
  readMark,
  summariseAttendance,
} from "@/lib/staff-attendance-rules";
import { loadStaffService } from "@/lib/staff-service";

export * from "@/lib/staff-attendance-rules";

/** Marks the register: everyone's, or the departments one heads. Others see their own days only. */
export const ATTENDANCE_DESK = ["staff.attendance.edit", STAFF_ATTENDANCE_DEPARTMENT] as const;
export const ATTENDANCE_SCOPE = { any: "staff.attendance.edit", own: STAFF_ATTENDANCE_DEPARTMENT } as const;

/** Why nobody is expected on a date: the holiday's name, "Sunday", or null. */
export function dayOffName(date: string, holidays: ReadonlyMap<string, string>): string | null {
  return holidays.get(date) ?? (getIsoDayOfWeek(date) === 7 ? "Sunday" : null);
}

/** Everyone, with the day they left when that is on record. */
export async function listAttendanceStaff() {
  const [rows, service] = await Promise.all([staffRows(), loadStaffService()]);
  return rows.map((x) => ({
    ...x,
    leftOn: x.status === "active" ? null : (service.of.get(x.staffId)?.leftOn ?? null),
  }));
}

function staffRows() {
  return db
    .select({
      staffId: staff.staffId,
      userId: staff.userId,
      name: staff.name,
      photoUrl: staff.photoUrl,
      employeeCode: staff.employeeCode,
      designationTitle: designation.title,
      deptId: staff.deptId,
      joinDate: staff.joinDate,
      status: staff.status,
    })
    .from(staff)
    .innerJoin(designation, eq(staff.designationId, designation.designationId))
    .orderBy(asc(staff.name), asc(staff.staffId));
}
export type AttendanceStaff = Awaited<ReturnType<typeof listAttendanceStaff>>[number];

/** Not yet left by that date. Left on an unknown day: only the days they were marked count. */
export function workedOn(p: { status: string; leftOn: string | null }, date: string): boolean {
  return p.status === "active" || (p.leftOn !== null && date <= p.leftOn);
}

/** Marks between two dates, and leave (approved or still waiting) touching them. */
async function loadMarksAndLeave(from: string, to: string, staffId?: number) {
  return Promise.all([
    db
      .select()
      .from(staffAttendance)
      .where(
        and(
          gte(staffAttendance.workDate, from),
          lte(staffAttendance.workDate, to),
          staffId ? eq(staffAttendance.staffId, staffId) : undefined,
        ),
      ),
    db
      .select({
        staffId: staffLeave.staffId,
        fromDate: staffLeave.fromDate,
        toDate: staffLeave.toDate,
        halfDay: staffLeave.halfDay,
        halfDaySlot: staffLeave.halfDaySlot,
        status: staffLeave.status,
        typeName: leaveType.name,
      })
      .from(staffLeave)
      .innerJoin(leaveType, eq(staffLeave.leaveTypeId, leaveType.leaveTypeId))
      .where(
        and(
          inArray(staffLeave.status, ["approved", "pending", "hod_approved"]),
          lte(staffLeave.fromDate, to),
          gte(staffLeave.toDate, from),
          staffId ? eq(staffLeave.staffId, staffId) : undefined,
        ),
      ),
  ]);
}

/** Everyone to be marked on a date, with what is saved and any leave. */
export async function loadRegister(date: string, canSee: (s: { deptId: number }) => boolean) {
  const [people, [marks, leaves], holidays] = await Promise.all([
    listAttendanceStaff(),
    loadMarksAndLeave(date, date),
    daysOffBetween(date, date, "staff"),
  ]);
  const markOf = new Map(marks.map((m) => [m.staffId, m]));
  const rows = people
    .filter(
      (p) =>
        canSee(p) &&
        // Someone who has left stays on the days they worked, or were marked.
        (markOf.has(p.staffId) || (workedOn(p, date) && (!p.joinDate || p.joinDate <= date))),
    )
    .map((p) => {
      const m = markOf.get(p.staffId);
      const mine = leaves.filter((l) => l.staffId === p.staffId);
      const approved = mine.find((l) => l.status === "approved") ?? null;
      return {
        ...p,
        saved: readMark(m?.status),
        inTime: m?.inTime?.slice(0, 5) ?? null,
        outTime: m?.outTime?.slice(0, 5) ?? null,
        leave: approved ? (approved.halfDay === 1 ? ("half" as const) : ("full" as const)) : null,
        leaveName: approved?.typeName ?? null,
        leaveWaiting: !approved && mine.length > 0,
      };
    });
  return { rows, dayOff: dayOffName(date, holidays) };
}

export type PersonDay = AttendanceDay & {
  offName: string | null;
  inTime: string | null;
  outTime: string | null;
  leaveName: string | null;
  /** Not counted: still to come, before the person joined, or after they left. */
  outside: boolean;
};

export type PersonMonth = AttendanceStaff & { days: PersonDay[]; summary: AttendanceSummary };

/** Each person's days and figures for a month ("YYYY-MM"). */
export async function loadAttendanceMonth(
  month: string,
  today: string,
  opts: { staffId?: number; canSee?: (s: { deptId: number }) => boolean } = {},
): Promise<PersonMonth[]> {
  const [y, m] = month.split("-").map(Number);
  const from = `${month}-01`;
  const to = `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`;
  const [people, [marks, leaves], holidays] = await Promise.all([
    listAttendanceStaff(),
    loadMarksAndLeave(from, to, opts.staffId),
    daysOffBetween(from, to, "staff"),
  ]);
  const dates = listIsoDatesBetween(from, to);
  const approved = leaves.filter((l) => l.status === "approved");
  const markOf = new Map(marks.map((x) => [`${x.staffId}:${x.workDate}`, x]));
  const marked = new Set(marks.map((x) => x.staffId));

  return people
    .filter(
      (p) =>
        (opts.staffId ? p.staffId === opts.staffId : true) &&
        (opts.canSee?.(p) ?? true) &&
        (opts.staffId !== undefined ||
          marked.has(p.staffId) ||
          (workedOn(p, from) && (!p.joinDate || p.joinDate <= to))),
    )
    .map((p) => {
      const mine = approved.filter((l) => l.staffId === p.staffId);
      const days: PersonDay[] = dates.map((date) => {
        const x = markOf.get(`${p.staffId}:${date}`);
        const mark: AttendanceMark | null = readMark(x?.status);
        const onLeave = mine.find((l) => l.fromDate <= date && l.toDate >= date);
        const offName = dayOffName(date, holidays);
        return {
          date,
          mark,
          leave: onLeave ? (onLeave.halfDay === 1 ? "half" : "full") : null,
          dayOff: offName !== null,
          offName,
          inTime: x?.inTime?.slice(0, 5) ?? null,
          outTime: x?.outTime?.slice(0, 5) ?? null,
          leaveName: onLeave?.typeName ?? null,
          outside:
            date > today ||
            (!mark && Boolean(p.joinDate && date < p.joinDate)) ||
            (!mark && !workedOn(p, date)),
        };
      });
      return { ...p, days, summary: summariseAttendance(days.filter((d) => !d.outside)) };
    });
}

/** How many of a day's staff this person still has to mark; 0 on a Sunday or holiday. */
export async function countUnmarked(date: string, marker: { userId: number; isSuper: boolean }, canSee: (s: { deptId: number }) => boolean): Promise<number> {
  const { rows, dayOff } = await loadRegister(date, canSee);
  return dayOff ? 0 : rows.filter((x) => x.saved === null && !isOwnMark(marker, x.userId)).length;
}

/** Working days of this month, today included, with somebody this person still has to mark; the oldest first. */
export async function listDaysToMark(today: string, marker: { userId: number; isSuper: boolean }): Promise<string[]> {
  const people = await loadAttendanceMonth(today.slice(0, 7), today);
  const days = new Set<string>();
  for (const p of people) {
    if (isOwnMark(marker, p.userId)) continue;
    for (const d of p.days) if (!d.outside && dayResult(d) === "unmarked") days.add(d.date);
  }
  return [...days].sort();
}
