/**
 * Class attendance by day: the classes of a day with who was present, the ones
 * nobody took attendance for, students missing for days and one student's place. Rules: `attendance-day-rules.ts`.
 */
import { and, asc, eq, gte, inArray, lte, sql } from "drizzle-orm";

import { db, type Tx } from "@/db";
import {
  academicYear,
  attendanceRecord,
  attendanceSession,
  auditLog,
  batch,
  course,
  courseOffering,
  curriculumCourse,
  enrollment,
  masterValue,
  section,
  staff,
  student,
  studentLeaveRequest,
  substitution,
  timetableSlot,
  userAccount,
} from "@/db/schema";
import { offFor } from "@/lib/academic-calendar-rules";
import {
  addDaysIso,
  effectiveValidity,
  formatTimeShort,
  getIsoDayOfWeek,
  getSlotsForDate,
  isDateWithinValidity,
  weekdayLabel,
} from "@/lib/academics";
import {
  ABSENT_DAYS_SETTING,
  absentRun,
  classesNotTaken,
  classKey,
  daysAfter,
  DEFAULT_ABSENT_DAYS,
  markOf,
  sameTimeClass,
  timesProblem,
  type Mark,
} from "@/lib/attendance-day-rules";
import type { SessionUser } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { getBatchStates } from "@/lib/batch-states";
import { isOpenBatch } from "@/lib/batch-rules";
import { nowIndia } from "@/lib/class-cover";
import { isNotHeld, isOver } from "@/lib/class-cover-rules";
import { listOffSpans, whyNoClasses } from "@/lib/days-off";
import { loadClassStops } from "@/lib/duty-days";
import { whyStopped } from "@/lib/duty-days-rules";
import { formatIndiaDate } from "@/lib/leave-rules";
import { getMaster, getMasterValue } from "@/lib/masters";
import { rollNoShown } from "@/lib/roll-no";
import { getSetting } from "@/lib/settings";
import {
  ATTENDANCE_TAKE_ANY,
  getLockedEditScope,
  getTeachingScope,
  headedOfferingIds,
  scopeIncludes,
} from "@/lib/teaching-access";

type Exec = typeof db | Tx;

/** The overview. */
export const ATTENDANCE_PATH = "/attendance";
/** The classes of a day. */
export const CLASSES_PATH = `${ATTENDANCE_PATH}/classes`;
/** A batch's month, students against days. */
export const REGISTER_PATH = `${ATTENDANCE_PATH}/register`;
/** Low attendance, a student's days and the monthly register. */
export const ATTENDANCE_REPORT = ["attendance.report.view", "attendance.warning.send"] as const;
export const dayPath = (date: string) => `${CLASSES_PATH}?date=${date}`;
/** The log of one student's mark changed on their record. */
export const ONE_MARK_CHANGED = "attendance.records.change";
export const studentPath = (enrollmentId: number) => `${ATTENDANCE_PATH}/students/${enrollmentId}`;

/** "Monday, 21/12/2026" */
export const longDate = (date: string) => `${weekdayLabel(getIsoDayOfWeek(date))}, ${formatIndiaDate(date)}`;

// ---- Who sees and marks which classes ------------------------------------------------

type ClassRef = { offeringId: number; staffIds: ReadonlyArray<number | null> };

/** Which classes someone may mark, which are their own, and whether they see the rest too. */
export async function attendanceViewer(session: Pick<SessionUser, "userId" | "isSuper" | "permissions">) {
  const canTake = hasPermission(session, "attendance.session.take");
  const seesAll =
    hasPermission(session, ATTENDANCE_TAKE_ANY) || ATTENDANCE_REPORT.some((p) => hasPermission(session, p));
  const [scope, headed, corrects] = await Promise.all([
    getTeachingScope(session, ATTENDANCE_TAKE_ANY),
    headedOfferingIds(session, ATTENDANCE_TAKE_ANY),
    getLockedEditScope(session),
  ]);
  const { staffId } = scope;
  const headedIds = new Set(headed);
  const taught = scope.all ? new Set<number>() : scope.offeringIds;
  return {
    canTake,
    seesAll,
    /** Teaches something, so "My classes" has a meaning. */
    teaches: canTake && !scope.all && taught.size > 0,
    scope,
    /** Theirs to teach that day, of a department they head, or of their subject with no teacher named. */
    isOwn: (x: ClassRef) =>
      headedIds.has(x.offeringId) ||
      (staffId !== null && x.staffIds.includes(staffId)) ||
      (x.staffIds.every((id) => id === null) && taught.has(x.offeringId)),
    mayMark: (x: ClassRef) =>
      canTake && (scopeIncludes(scope, x.offeringId) || (staffId !== null && x.staffIds.includes(staffId))),
    /** May open and correct its saved attendance, e.g. as the coordinator of the batch. */
    mayCorrect: (x: { offeringId: number }) => canTake && scopeIncludes(corrects, x.offeringId),
  };
}

// ---- A day ---------------------------------------------------------------------------

export type DayClassState = "taken" | "not_taken" | "later" | "not_held";

export type DayClass = {
  key: string;
  slotId: number | null;
  sessionId: number | null;
  offeringId: number;
  batchId: number;
  batchName: string;
  sectionName: string | null;
  title: string;
  startTime: string | null;
  endTime: string | null;
  staffIds: Array<number | null>;
  teacher: string | null;
  isExtra: boolean;
  state: DayClassState;
  /** Saved so many days after the class; 0: the same day, or not saved. */
  savedLate: number;
  /** Why it was called off, if somebody said so. */
  notHeldReason: string | null;
  present: number;
  /** Without those on hospital duty: the class doesn't count for them. */
  total: number;
  atHospital: number;
  /** Attendance was saved at this time (ms) and removed again. */
  removedAt: number | null;
  /** Who was there (enrollments). */
  there: number[];
  /** Who was not, by roll number. */
  away: AwayStudent[];
};

export type AwayStudent = {
  enrollmentId: number;
  name: string;
  rollNo: string | null;
  mark: "absent" | "leave";
  remark: string | null;
};

/** Reads a record's status by id, else by its code. */
export async function markReader() {
  const rows = await getMaster("attendance_status", { includeInactive: true });
  const byId = new Map(rows.map((s) => [s.valueId, s]));
  const byCode = new Map(rows.map((s) => [s.code.toLowerCase(), s]));
  return (r: { status: string; statusId: number | null }): Mark => {
    const known = (r.statusId !== null ? byId.get(r.statusId) : undefined) ?? byCode.get(r.status.toLowerCase());
    return markOf(known?.code ?? r.status, known?.extra);
  };
}

/** Every class of a day: from the timetable, and extra ones that have attendance. */
export async function loadAttendanceDay(date: string, now = nowIndia()) {
  const [day, free, sessions, removed, read] = await Promise.all([
    getSlotsForDate({}, date),
    getMasterValue("slot_type", "free", { includeInactive: true }),
    db
      .select({
        sessionId: attendanceSession.sessionId,
        slotId: attendanceSession.slotId,
        offeringId: attendanceSession.offeringId,
        batchId: batch.batchId,
        batchName: batch.name,
        sectionName: section.name,
        title: course.title,
        startTime: attendanceSession.startTime,
        endTime: attendanceSession.endTime,
        staffId: attendanceSession.takenBy,
        teacher: staff.name,
        savedAt: sql<number>`unix_timestamp(${attendanceSession.createdAt})`,
      })
      .from(attendanceSession)
      .innerJoin(courseOffering, eq(attendanceSession.offeringId, courseOffering.offeringId))
      .innerJoin(batch, eq(courseOffering.batchId, batch.batchId))
      .innerJoin(curriculumCourse, eq(courseOffering.ccId, curriculumCourse.ccId))
      .innerJoin(course, eq(curriculumCourse.courseId, course.courseId))
      .leftJoin(section, eq(attendanceSession.sectionId, section.sectionId))
      .leftJoin(staff, eq(attendanceSession.takenBy, staff.staffId))
      .where(and(eq(attendanceSession.sessionDate, date), eq(attendanceSession.isActive, 1))),
    db
      .select({ slotId: attendanceSession.slotId, at: sql<number>`min(unix_timestamp(${attendanceSession.createdAt}))` })
      .from(attendanceSession)
      .where(and(eq(attendanceSession.sessionDate, date), eq(attendanceSession.isActive, 0)))
      .groupBy(attendanceSession.slotId),
    markReader(),
  ]);
  const records =
    sessions.length > 0
      ? await db
          .select({
            sessionId: attendanceRecord.sessionId,
            enrollmentId: attendanceRecord.enrollmentId,
            status: attendanceRecord.status,
            statusId: attendanceRecord.statusId,
            remark: attendanceRecord.remark,
            name: student.name,
            rollNo: rollNoShown,
          })
          .from(attendanceRecord)
          .innerJoin(enrollment, eq(attendanceRecord.enrollmentId, enrollment.enrollmentId))
          .innerJoin(student, eq(enrollment.studentId, student.studentId))
          .where(inArray(attendanceRecord.sessionId, sessions.map((s) => s.sessionId)))
          .orderBy(asc(rollNoShown), asc(student.name))
      : [];
  type Counts = Pick<DayClass, "present" | "total" | "atHospital" | "there" | "away">;
  const none = (): Counts => ({ present: 0, total: 0, atHospital: 0, there: [], away: [] });
  const counts = new Map<number, Counts>();
  for (const x of records) {
    const n = counts.get(x.sessionId) ?? none();
    counts.set(x.sessionId, n);
    const mark = read(x);
    if (mark === "hospital_duty") {
      n.atHospital += 1;
      continue;
    }
    n.total += 1;
    if (mark === "present" || mark === "on_duty") {
      n.present += 1;
      n.there.push(x.enrollmentId);
    } else {
      // A leave's remark may hold its reason, which is private.
      n.away.push({ enrollmentId: x.enrollmentId, name: x.name, rollNo: x.rollNo, mark, remark: mark === "leave" ? null : x.remark });
    }
  }
  // A register without a single student counts as not taken.
  const taken = sessions.filter((s) => counts.has(s.sessionId));
  const bySlot = new Map(taken.filter((s) => s.slotId !== null).map((s) => [s.slotId!, s]));

  const slots = day.slots.filter((s) => !free || s.slotTypeLabel !== free.label);
  const shown = new Set<number>();
  const removedSlots = new Map(removed.map((x) => [x.slotId, Number(x.at) * 1000]));
  const classes = slots.map((s): DayClass => {
    const done = bySlot.get(s.slotId);
    if (done) shown.add(done.sessionId);
    return {
      key: `t${s.slotId}`,
      slotId: s.slotId,
      sessionId: done?.sessionId ?? null,
      offeringId: s.offeringId,
      batchId: s.batchId,
      batchName: s.batchName,
      sectionName: s.sectionName,
      title: s.courseTitle,
      startTime: s.startTime,
      endTime: s.endTime,
      staffIds: [...new Set([s.effectiveStaffId, s.originalStaffId])],
      teacher: s.effectiveStaffName,
      isExtra: s.isExtra,
      state: done
        ? "taken"
        : s.isNotHeld
          ? "not_held"
          : date > now.date || (date === now.date && formatTimeShort(s.startTime) > now.time)
            ? "later"
            : "not_taken",
      notHeldReason: s.notHeldReason,
      savedLate: done ? daysAfter(indiaTime(done.savedAt).date, date) : 0,
      removedAt: done ? null : (removedSlots.get(s.slotId) ?? null),
      ...(done ? counts.get(done.sessionId)! : none()),
    };
  });
  for (const s of taken) {
    if (shown.has(s.sessionId)) continue;
    classes.push({
      ...s,
      key: `s${s.sessionId}`,
      staffIds: [s.staffId],
      isExtra: s.slotId === null,
      state: "taken",
      notHeldReason: null,
      savedLate: daysAfter(indiaTime(s.savedAt).date, date),
      removedAt: null,
      ...counts.get(s.sessionId)!,
    });
  }
  classes.sort((a, b) => (a.startTime ?? "").localeCompare(b.startTime ?? "") || a.title.localeCompare(b.title));
  return { holiday: day.isHoliday ? (day.holidayTitle ?? "Holiday") : null, batchesOff: day.batchesOff, classes };
}

export type NotTaken = {
  date: string;
  slotId: number;
  offeringId: number;
  sectionId: number | null;
  startTime: string;
  endTime: string;
  /** Who should take it: the substitute, else the class's own teacher. */
  staffId: number | null;
};

/** Classes of the running year that are over and have no attendance, the latest day first. */
export async function listNotTaken(
  now = nowIndia(),
  only: (x: ClassRef) => boolean = () => true,
  /** One batch only; left out: every batch. */
  batchId?: number,
): Promise<NotTaken[]> {
  const [ay] = await db
    .select({ ayId: academicYear.ayId, startDate: academicYear.startDate, endDate: academicYear.endDate })
    .from(academicYear)
    .where(eq(academicYear.isCurrent, 1))
    .limit(1);
  if (!ay) return [];
  const [rows, states] = await Promise.all([
    db
      .select({
        slotId: timetableSlot.slotId,
        offeringId: timetableSlot.offeringId,
        batchId: courseOffering.batchId,
        staffId: timetableSlot.staffId,
        sectionId: timetableSlot.sectionId,
        dayOfWeek: timetableSlot.dayOfWeek,
        startTime: timetableSlot.startTime,
        endTime: timetableSlot.endTime,
        validFrom: timetableSlot.validFrom,
        validTo: timetableSlot.validTo,
        slotType: timetableSlot.slotType,
        typeCode: masterValue.code,
        addedOn: sql<string>`date_format(${timetableSlot.createdAt}, '%Y-%m-%d')`,
      })
      .from(timetableSlot)
      .innerJoin(courseOffering, eq(timetableSlot.offeringId, courseOffering.offeringId))
      .leftJoin(masterValue, eq(timetableSlot.slotTypeId, masterValue.valueId))
      .where(
        and(
          eq(courseOffering.ayId, ay.ayId),
          eq(courseOffering.isActive, 1),
          eq(timetableSlot.isActive, 1),
          batchId ? eq(courseOffering.batchId, batchId) : undefined,
        ),
      ),
    getBatchStates(),
  ]);
  const slots = rows
    .filter((x) => (x.typeCode ?? x.slotType) !== "free" && isOpenBatch(states.get(x.batchId)?.state))
    .map((x) => ({ ...x, ayStart: ay.startDate, ayEnd: ay.endDate }));
  if (slots.length === 0) return [];

  const until = now.date;
  const from = slots.reduce((d, x) => (x.addedOn < d ? x.addedOn : d), until);
  const ids = slots.map((x) => x.slotId);
  const [spans, stops, taken, covers] = await Promise.all([
    listOffSpans(from, until),
    loadClassStops({ from, to: until, batchIds: [...new Set(slots.map((x) => x.batchId))] }),
    db
      .selectDistinct({ slotId: attendanceSession.slotId, date: attendanceSession.sessionDate })
      .from(attendanceSession)
      .innerJoin(attendanceRecord, eq(attendanceRecord.sessionId, attendanceSession.sessionId))
      .where(and(inArray(attendanceSession.slotId, ids), eq(attendanceSession.isActive, 1), gte(attendanceSession.sessionDate, from))),
    db
      .select({
        slotId: substitution.slotId,
        date: substitution.subDate,
        status: substitution.status,
        staffId: substitution.substituteStaffId,
      })
      .from(substitution)
      .where(and(inArray(substitution.slotId, ids), gte(substitution.subDate, from), lte(substitution.subDate, until))),
  ]);
  const settled = new Set(taken.map((x) => classKey(x.slotId!, x.date)));
  const substitute = new Map<string, number | null>();
  for (const x of covers) {
    if (isNotHeld(x.status)) settled.add(classKey(x.slotId, x.date));
    else if (x.status === "assigned" || x.status === "accepted") substitute.set(classKey(x.slotId, x.date), x.staffId);
  }
  const out: NotTaken[] = [];
  const isOff = (d: string, x: (typeof slots)[number]) => offFor(spans, d, x.batchId) !== null || whyStopped(stops, d, x) !== null;
  for (const { date, item } of classesNotTaken({ classes: slots, until, isOff, settled })) {
    if (!isOver({ date, endTime: item.endTime }, now)) continue;
    const stand = substitute.get(classKey(item.slotId, date));
    if (!only({ offeringId: item.offeringId, staffIds: stand == null ? [item.staffId] : [stand, item.staffId] })) continue;
    const { slotId, offeringId, sectionId, startTime, endTime } = item;
    out.push({ date, slotId, offeringId, sectionId, startTime, endTime, staffId: stand ?? item.staffId });
  }
  return out;
}

export type TeacherToRemind = { staffId: number; name: string; userId: number | null; classes: number; oldest: string };

/** Who has classes without attendance, most first; and how many classes nobody can be reminded of. */
export async function listTeachersToRemind(
  list: readonly NotTaken[],
): Promise<{ teachers: TeacherToRemind[]; withoutTeacher: number }> {
  const byStaff = new Map<number, NotTaken[]>();
  for (const x of list) if (x.staffId !== null) byStaff.set(x.staffId, [...(byStaff.get(x.staffId) ?? []), x]);
  const people =
    byStaff.size > 0
      ? await db
          .select({ staffId: staff.staffId, name: staff.name, userId: staff.userId })
          .from(staff)
          .where(and(inArray(staff.staffId, [...byStaff.keys()]), eq(staff.status, "active")))
      : [];
  const teachers = people
    .map((p) => {
      const own = byStaff.get(p.staffId)!;
      return { ...p, classes: own.length, oldest: own[own.length - 1].date };
    })
    .sort((a, b) => b.classes - a.classes || a.name.localeCompare(b.name));
  return { teachers, withoutTeacher: list.length - teachers.reduce((n, x) => n + x.classes, 0) };
}

// ---- Students missing for days -------------------------------------------------------

/** Further back than this a run is not followed. */
const LOOK_BACK_DAYS = 120;

export async function getAbsentDaysAlert(): Promise<number> {
  const n = Number(await getSetting<number>(ABSENT_DAYS_SETTING, DEFAULT_ABSENT_DAYS));
  return Number.isInteger(n) && n >= 1 ? n : DEFAULT_ABSENT_DAYS;
}

/** Students absent from every class for `least` days in a row up to the last day with attendance, longest first. */
export async function listLongAbsent(today: string, least: number, batchIds: readonly number[] | null = null) {
  if (batchIds?.length === 0) return [];
  const from = addDaysIso(today, -LOOK_BACK_DAYS);
  const [rows, read, states] = await Promise.all([
    db
      .select({
        enrollmentId: enrollment.enrollmentId,
        batchId: enrollment.batchId,
        batchName: batch.name,
        rollNo: rollNoShown,
        name: student.name,
        date: attendanceSession.sessionDate,
        status: attendanceRecord.status,
        statusId: attendanceRecord.statusId,
      })
      .from(attendanceRecord)
      .innerJoin(attendanceSession, eq(attendanceRecord.sessionId, attendanceSession.sessionId))
      .innerJoin(enrollment, eq(attendanceRecord.enrollmentId, enrollment.enrollmentId))
      .innerJoin(student, eq(enrollment.studentId, student.studentId))
      .innerJoin(batch, eq(enrollment.batchId, batch.batchId))
      .where(
        and(
          eq(attendanceSession.isActive, 1),
          gte(attendanceSession.sessionDate, from),
          lte(attendanceSession.sessionDate, today),
          eq(enrollment.status, "active"),
          batchIds ? inArray(enrollment.batchId, [...batchIds]) : undefined,
        ),
      ),
    markReader(),
    getBatchStates(),
  ]);
  type Person = Pick<(typeof rows)[number], "enrollmentId" | "batchName" | "rollNo" | "name"> & { days: Map<string, Mark[]> };
  const people = new Map<number, Person>();
  for (const x of rows) {
    if (!isOpenBatch(states.get(x.batchId)?.state)) continue;
    const p = people.get(x.enrollmentId) ?? { ...x, days: new Map<string, Mark[]>() };
    p.days.set(x.date, [...(p.days.get(x.date) ?? []), read(x)]);
    people.set(x.enrollmentId, p);
  }
  const first = [...people.values()].filter((p) => (absentRun(p.days)?.days ?? 0) >= least);
  if (first.length === 0) return [];
  const leaves = await db
    .select({ enrollmentId: studentLeaveRequest.enrollmentId, from: studentLeaveRequest.fromDate, to: studentLeaveRequest.toDate })
    .from(studentLeaveRequest)
    .where(
      and(
        inArray(studentLeaveRequest.enrollmentId, first.map((p) => p.enrollmentId)),
        eq(studentLeaveRequest.status, "approved"),
        gte(studentLeaveRequest.toDate, from),
      ),
    );
  return first
    .flatMap(({ days, ...p }) => {
      const run = absentRun(days, (d) => leaves.some((l) => l.enrollmentId === p.enrollmentId && l.from <= d && d <= l.to));
      return run && run.days >= least ? [{ ...p, ...run }] : [];
    })
    .sort((a, b) => b.days - a.days || a.name.localeCompare(b.name));
}

// ---- Who saved a class ---------------------------------------------------------------

const indiaClock = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kolkata",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
/** A database time (seconds since 1970) as the day and time in India. */
export function indiaTime(seconds: number): { date: string; time: string } {
  const [date, time] = indiaClock.format(new Date(Number(seconds) * 1000)).split(", ");
  return { date, time };
}

export type RegisterStep = { by: string; date: string; time: string; reason: string | null };

/** Who saved the attendance of a class first, and the last change after that. */
export async function registerHistory(sessionId: number): Promise<{ saved: RegisterStep | null; changed: RegisterStep | null }> {
  const rows = await db
    .select({
      action: auditLog.action,
      at: sql<number>`unix_timestamp(${auditLog.occurredAt})`,
      reason: sql<string | null>`json_unquote(json_extract(${auditLog.newValue}, '$.reason'))`,
      name: staff.name,
      username: userAccount.username,
    })
    .from(auditLog)
    .leftJoin(userAccount, eq(auditLog.userId, userAccount.userId))
    .leftJoin(staff, eq(staff.userId, auditLog.userId))
    .where(
      and(
        eq(auditLog.entityName, "attendance_session"),
        eq(auditLog.entityId, String(sessionId)),
        inArray(auditLog.action, [
          "attendance.session.create",
          "attendance.session.reactivate",
          "attendance.records.save",
          "attendance.session.edit_locked",
          "attendance.records.leave",
          ONE_MARK_CHANGED,
        ]),
      ),
    )
    .orderBy(asc(auditLog.logId));
  // Removed and marked again: only the last time counts.
  const start = rows.findLastIndex((x) => x.action === "attendance.session.create" || x.action === "attendance.session.reactivate");
  const steps = rows.slice(start + 1).map((x): RegisterStep => ({
    by: x.name ?? x.username ?? "The ERP",
    ...indiaTime(x.at),
    reason: x.reason && x.reason !== "null" ? x.reason : null,
  }));
  return { saved: steps[0] ?? null, changed: steps.length > 1 ? steps[steps.length - 1] : null };
}

// ---- Whether attendance can be saved for a class -------------------------------------

export type RegisterTarget = {
  sessionId: number | null;
  slotId: number | null;
  offeringId: number;
  sectionId: number | null;
  sessionDate: string;
  startTime: string | null;
  endTime: string | null;
};

const at = (x: { startTime: string | null; endTime: string | null }) =>
  `${formatTimeShort(x.startTime)} to ${formatTimeShort(x.endTime)}`;

/** Why attendance can't be saved for this class on this day, or null. */
export async function registerProblem(t: RegisterTarget, exec: Exec = db): Promise<string | null> {
  const now = nowIndia();
  if (t.sessionDate > now.date) return "This day has not come yet.";
  const notStarted = (startTime: string | null) =>
    t.sessionDate === now.date && startTime !== null && formatTimeShort(startTime) > now.time
      ? `This class starts at ${formatTimeShort(startTime)}. Mark it from then on.`
      : null;
  // The day and time of a timetable class already taken never change.
  if (t.sessionId !== null && t.slotId !== null) return null;

  let timed: { sectionId: number | null; startTime: string | null; endTime: string | null } = t;
  if (t.slotId !== null) {
    const [slot] = await exec
      .select({
        batchId: courseOffering.batchId,
        sectionId: timetableSlot.sectionId,
        startTime: timetableSlot.startTime,
        endTime: timetableSlot.endTime,
        dayOfWeek: timetableSlot.dayOfWeek,
        validFrom: timetableSlot.validFrom,
        validTo: timetableSlot.validTo,
        isActive: timetableSlot.isActive,
        offered: courseOffering.isActive,
        ayStart: academicYear.startDate,
        ayEnd: academicYear.endDate,
      })
      .from(timetableSlot)
      .innerJoin(courseOffering, eq(timetableSlot.offeringId, courseOffering.offeringId))
      .innerJoin(academicYear, eq(courseOffering.ayId, academicYear.ayId))
      .where(eq(timetableSlot.slotId, t.slotId))
      .limit(1);
    if (!slot || slot.isActive !== 1 || slot.offered !== 1) return "This class is not on the timetable any more.";
    const span = effectiveValidity(slot.validFrom, slot.validTo, slot.ayStart, slot.ayEnd);
    if (slot.dayOfWeek !== getIsoDayOfWeek(t.sessionDate) || !isDateWithinValidity(t.sessionDate, span.validFrom, span.validTo)) {
      return `The timetable has no such class on ${longDate(t.sessionDate)}.`;
    }
    const [closed, stops, [cover]] = await Promise.all([
      whyNoClasses(t.sessionDate, slot.batchId),
      loadClassStops({ from: t.sessionDate, to: t.sessionDate, batchIds: [slot.batchId] }, exec),
      exec
        .select({ status: substitution.status })
        .from(substitution)
        .where(and(eq(substitution.slotId, t.slotId), eq(substitution.subDate, t.sessionDate)))
        .limit(1),
    ]);
    const extra = "If it was held after all, add it as an extra class.";
    const off = closed ?? whyStopped(stops, t.sessionDate, slot)?.title;
    if (off) return `No classes on this day (${off}). ${extra}`;
    if (isNotHeld(cover?.status)) return "This class is marked as not held on this day. Undo that first, on the day's page.";
    const early = notStarted(slot.startTime);
    if (early) return early;
    timed = slot;
  } else {
    const wrong = timesProblem(t.startTime, t.endTime) ?? notStarted(t.startTime);
    if (wrong) return wrong;
  }

  const saved = await exec
    .select({
      sessionId: attendanceSession.sessionId,
      sectionId: attendanceSession.sectionId,
      startTime: attendanceSession.startTime,
      endTime: attendanceSession.endTime,
    })
    .from(attendanceSession)
    .where(
      and(
        eq(attendanceSession.offeringId, t.offeringId),
        eq(attendanceSession.sessionDate, t.sessionDate),
        eq(attendanceSession.isActive, 1),
      ),
    );
  const self = saved.find((x) => x.sessionId === t.sessionId);
  // Correcting the marks of an extra class, its times as they were.
  if (self && at(self) === at(t)) return null;
  const twice = sameTimeClass(timed, saved.filter((x) => x.sessionId !== t.sessionId));
  if (twice) return `Attendance of this subject is already saved for ${at(twice)} on this day.`;
  if (t.slotId !== null) return null;

  const [offering] = await exec
    .select({ batchId: courseOffering.batchId })
    .from(courseOffering)
    .where(eq(courseOffering.offeringId, t.offeringId))
    .limit(1);
  if (!offering) return "This subject was not found.";
  const day = await getSlotsForDate({ batchId: offering.batchId }, t.sessionDate);
  const planned = sameTimeClass(
    t,
    day.slots.filter((x) => x.offeringId === t.offeringId && !x.isNotHeld),
  );
  return planned ? `This class is on the timetable from ${at(planned)}. Mark it there, not as an extra class.` : null;
}

// ---- One student ---------------------------------------------------------------------

export async function loadStudentPlace(enrollmentId: number) {
  const [row] = await db
    .select({
      enrollmentId: enrollment.enrollmentId,
      studentId: student.studentId,
      name: student.name,
      admissionNo: student.admissionNo,
      rollNo: rollNoShown,
      status: enrollment.status,
      batchId: enrollment.batchId,
      batchName: batch.name,
      ayLabel: academicYear.label,
      isThisYear: academicYear.isCurrent,
      sectionId: enrollment.sectionId,
      joinedOn: student.admissionDate,
    })
    .from(enrollment)
    .innerJoin(student, eq(enrollment.studentId, student.studentId))
    .innerJoin(batch, eq(enrollment.batchId, batch.batchId))
    .innerJoin(academicYear, eq(enrollment.ayId, academicYear.ayId))
    .where(eq(enrollment.enrollmentId, enrollmentId))
    .limit(1);
  return row ?? null;
}
