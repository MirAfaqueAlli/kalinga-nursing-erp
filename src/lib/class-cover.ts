/** Substitute teachers: requests for one, who is free to take them, and what opens or closes them. */
import { and, asc, count, desc, eq, gt, gte, inArray, isNotNull, isNull, lt, lte, ne, or, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/mysql-core";

import { db, withTransaction, type Tx } from "@/db";
import {
  academicYear,
  attendanceSession,
  auditLog,
  batch,
  clinicalPosting,
  clinicalRotation,
  course,
  courseOffering,
  curriculumCourse,
  designation,
  enrollment,
  exam,
  examSchedule,
  offeringFaculty,
  section,
  staff,
  staffAttendance,
  staffLeave,
  student,
  substitution,
  timetableSlot,
} from "@/db/schema";
import { offFor, type OffSpan } from "@/lib/academic-calendar-rules";
import { getHalfDaySplitTime, syncAllOpenSubstitutionsInWindow } from "@/lib/academics";
import { listOffSpans } from "@/lib/days-off";
import { loadClassStops, loadExamDuties, loadHospitalTeachers } from "@/lib/duty-days";
import { NO_DUTY_DAYS, paperTime, whyStopped, type ClassStops } from "@/lib/duty-days-rules";
import { cancelCovers, tellCoversCancelled, type CancelledCover } from "@/lib/academic-calendar";
import { recordAudit } from "@/lib/audit";
import { getBatchScope, scopeHasAny } from "@/lib/batch-coordination";
import { SUBSTITUTION_TASK } from "@/lib/batch-task";
import {
  ABSENT_REASON,
  COVER_NOT_HELD,
  COVER_TAKEN,
  COVER_TO_ARRANGE,
  dutyDuring,
  freeTeachers,
  isNotHeld,
  isOver,
  isTaken,
  requestToClose,
  whyNotFree,
  type CoverDay,
  type FreeTeacher,
} from "@/lib/class-cover-rules";
import { formatIndiaDate } from "@/lib/leave-rules";
import { isExtraClass } from "@/lib/timetable-grid-rules";
import {
  addDaysIso,
  coversToCancel,
  effectiveValidity,
  formatTimeShort,
  getIsoDayOfWeek,
  isDateWithinValidity,
  leaveCoversClass,
  timesOverlap,
  TEACHING_STAFF_TYPES,
  weekdayLabel,
} from "@/lib/timetable-rules";
import { sendUpdate } from "@/lib/user-updates";

type Exec = Pick<typeof db, "select" | "selectDistinct">;

export const COVER_PATH = "/academics/substitutions";
export const MY_COVERS = `${COVER_PATH}?view=mine`;
/** All classes of one absent teacher; 0 stands for classes without a teacher. */
export const absencePath = (teacherId: number | null) => `${COVER_PATH}/${teacherId ?? 0}`;

/** Whose classes a login arranges cover for: every batch's (no `batchIds`), some batches', or none. */
export async function coverScope(user: Parameters<typeof getBatchScope>[0]) {
  const scope = await getBatchScope(user, SUBSTITUTION_TASK);
  return {
    scope,
    arranges: scopeHasAny(scope),
    batchIds: scope.all ? undefined : [...scope.batchIds],
  };
}

/** Today and the time of day in India. */
export function nowIndia(): { date: string; time: string } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    dateStyle: "short",
    timeStyle: "short",
    hourCycle: "h23",
  }).formatToParts(new Date());
  const of = (type: string) => parts.find((p) => p.type === type)?.value ?? "00";
  return { date: `${of("year")}-${of("month")}-${of("day")}`, time: `${of("hour")}:${of("minute")}` };
}

/** Covers of classes not over yet. */
export function stillToCome(now = nowIndia()): SQL {
  return or(
    gt(substitution.subDate, now.date),
    and(eq(substitution.subDate, now.date), gt(timetableSlot.endTime, `${now.time}:00`)),
  )!;
}

const substitute = alias(staff, "substitute");

export type CoverRow = Awaited<ReturnType<typeof listCovers>>[number];

/** Classes called off while nobody was away are no covers: left out unless `calledOff`. */
export async function listCovers(p: {
  where: SQL | undefined;
  exec?: Exec;
  latestFirst?: boolean;
  limit?: number;
  calledOff?: boolean;
}) {
  const q = (p.exec ?? db)
    .select({
      subId: substitution.subId,
      slotId: substitution.slotId,
      date: substitution.subDate,
      status: substitution.status,
      leaveId: substitution.leaveId,
      leaveFrom: staffLeave.fromDate,
      leaveTo: staffLeave.toDate,
      reason: substitution.reason,
      teacherId: substitution.originalStaffId,
      teacherName: staff.name,
      teacherUserId: staff.userId,
      substituteId: substitution.substituteStaffId,
      substituteName: substitute.name,
      substituteUserId: substitute.userId,
      startTime: timetableSlot.startTime,
      endTime: timetableSlot.endTime,
      sectionId: timetableSlot.sectionId,
      sectionName: section.name,
      batchId: courseOffering.batchId,
      batchName: batch.name,
      ayId: courseOffering.ayId,
      courseId: course.courseId,
      title: course.title,
      code: course.code,
    })
    .from(substitution)
    .innerJoin(timetableSlot, eq(substitution.slotId, timetableSlot.slotId))
    .innerJoin(courseOffering, eq(timetableSlot.offeringId, courseOffering.offeringId))
    .innerJoin(curriculumCourse, eq(courseOffering.ccId, curriculumCourse.ccId))
    .innerJoin(course, eq(curriculumCourse.courseId, course.courseId))
    .innerJoin(batch, eq(courseOffering.batchId, batch.batchId))
    .leftJoin(section, eq(timetableSlot.sectionId, section.sectionId))
    .leftJoin(staff, eq(substitution.originalStaffId, staff.staffId))
    .leftJoin(substitute, eq(substitution.substituteStaffId, substitute.staffId))
    .leftJoin(staffLeave, eq(substitution.leaveId, staffLeave.leaveId))
    .where(p.calledOff ? p.where : and(p.where, ne(substitution.status, "called_off")))
    .orderBy(
      p.latestFirst ? desc(substitution.subDate) : asc(substitution.subDate),
      asc(timetableSlot.startTime),
      asc(substitution.subId),
    );
  return p.limit ? q.limit(p.limit) : q;
}

export const coverTime = (x: { startTime: string; endTime: string }) =>
  `${formatTimeShort(x.startTime)}–${formatTimeShort(x.endTime)}`;
export const coverWhere = (x: { batchName: string; sectionName: string | null }) =>
  x.sectionName ? `${x.batchName}, Section ${x.sectionName}` : x.batchName;
const coverDay = (date: string) => `${weekdayLabel(getIsoDayOfWeek(date))}, ${formatIndiaDate(date)}`;

/** "Anatomy, Thursday, 24/12/2026 at 10:00", or how many there are. */
function coverLines(list: readonly CoverRow[]): string {
  return shorten(list.map((x) => `${x.title}, ${coverDay(x.date)} at ${formatTimeShort(x.startTime)}, ${coverWhere(x)}`));
}
const shorten = (lines: readonly string[]) =>
  [...lines.slice(0, 3), ...(lines.length > 3 ? [`and ${lines.length - 3} more`] : [])].join("; ");

// ---- Counts ------------------------------------------------------------------------

/** Classes to come that nobody has taken or been asked for; of some batches, or all. */
export async function countCoversToArrange(batchIds?: readonly number[]): Promise<number> {
  if (batchIds && batchIds.length === 0) return 0;
  const rows = await db
    .select({ id: substitution.subId })
    .from(substitution)
    .innerJoin(timetableSlot, eq(substitution.slotId, timetableSlot.slotId))
    .innerJoin(courseOffering, eq(timetableSlot.offeringId, courseOffering.offeringId))
    .where(
      and(
        inArray(substitution.status, [...COVER_TO_ARRANGE]),
        stillToCome(),
        batchIds ? inArray(courseOffering.batchId, [...batchIds]) : undefined,
      ),
    );
  return rows.length;
}

/** Covers one was asked to take and hasn't answered. */
export async function countCoversToAnswer(userId: number): Promise<number> {
  const rows = await db
    .select({ id: substitution.subId })
    .from(substitution)
    .innerJoin(timetableSlot, eq(substitution.slotId, timetableSlot.slotId))
    .innerJoin(staff, eq(substitution.substituteStaffId, staff.staffId))
    .where(and(eq(staff.userId, userId), eq(substitution.status, "assigned"), stillToCome()));
  return rows.length;
}

// ---- Who is free -------------------------------------------------------------------

/** What keeps teachers busy or away on each of these days, read in one go however many there are. */
export async function loadCoverDays(dates: readonly string[], exec: Exec = db): Promise<Map<string, CoverDay>> {
  if (dates.length === 0) return new Map();
  const list = [...new Set(dates)].sort();
  const [first, last] = [list[0], list[list.length - 1]];
  const [slots, subs, leave, marks, exams, rotations, postings, split] = await Promise.all([
    exec
      .select({
        slotId: timetableSlot.slotId,
        staffId: timetableSlot.staffId,
        dayOfWeek: timetableSlot.dayOfWeek,
        startTime: timetableSlot.startTime,
        endTime: timetableSlot.endTime,
        validFrom: timetableSlot.validFrom,
        validTo: timetableSlot.validTo,
        ayStart: academicYear.startDate,
        ayEnd: academicYear.endDate,
      })
      .from(timetableSlot)
      .innerJoin(courseOffering, eq(timetableSlot.offeringId, courseOffering.offeringId))
      .innerJoin(academicYear, eq(courseOffering.ayId, academicYear.ayId))
      .where(
        and(
          inArray(timetableSlot.dayOfWeek, [...new Set(list.map(getIsoDayOfWeek))]),
          eq(timetableSlot.isActive, 1),
          eq(courseOffering.isActive, 1),
        ),
      ),
    exec
      .select({
        slotId: substitution.slotId,
        date: substitution.subDate,
        staffId: substitution.substituteStaffId,
        status: substitution.status,
        leaveId: substitution.leaveId,
        teacherId: substitution.originalStaffId,
      })
      .from(substitution)
      .where(inArray(substitution.subDate, list)),
    exec
      .select({
        staffId: staffLeave.staffId,
        from: staffLeave.fromDate,
        to: staffLeave.toDate,
        halfDay: staffLeave.halfDay,
        halfDaySlot: staffLeave.halfDaySlot,
      })
      .from(staffLeave)
      .where(and(eq(staffLeave.status, "approved"), lte(staffLeave.fromDate, last), gte(staffLeave.toDate, first))),
    exec
      .select({ staffId: staffAttendance.staffId, date: staffAttendance.workDate })
      .from(staffAttendance)
      .where(and(inArray(staffAttendance.workDate, list), inArray(staffAttendance.status, ["absent", "leave"]))),
    loadExamDuties(first, last, exec),
    exec
      .select({
        staffId: clinicalRotation.supervisorStaffId,
        from: clinicalRotation.startDate,
        to: clinicalRotation.endDate,
      })
      .from(clinicalRotation)
      .where(
        and(
          isNotNull(clinicalRotation.supervisorStaffId),
          eq(clinicalRotation.status, "active"),
          lte(clinicalRotation.startDate, last),
          gte(clinicalRotation.endDate, first),
        ),
      ),
    exec
      .selectDistinct({
        staffId: clinicalPosting.supervisorStaffId,
        from: clinicalPosting.startDate,
        to: clinicalPosting.endDate,
      })
      .from(clinicalPosting)
      .where(
        and(
          isNotNull(clinicalPosting.supervisorStaffId),
          eq(clinicalPosting.status, "active"),
          lte(clinicalPosting.startDate, last),
          gte(clinicalPosting.endDate, first),
        ),
      ),
    getHalfDaySplitTime(),
  ]);

  const within = (date: string) => (x: { from: string | null; to: string | null }) =>
    !!x.from && !!x.to && x.from <= date && x.to >= date;
  return new Map(
    list.map((date): [string, CoverDay] => {
      const subOf = new Map(subs.filter((x) => x.date === date).map((x) => [x.slotId, x]));
      const classes: CoverDay["classes"] = [];
      const away: CoverDay["away"] = [];
      for (const x of slots) {
        if (x.dayOfWeek !== getIsoDayOfWeek(date)) continue;
        const v = effectiveValidity(x.validFrom, x.validTo, x.ayStart, x.ayEnd);
        if (!isDateWithinValidity(date, v.validFrom, v.validTo)) continue;
        const sub = subOf.get(x.slotId);
        // Leave has its own hours (half days); any other reason keeps the teacher away for the class itself.
        if (sub?.teacherId && sub.leaveId === null && sub.status !== "cancelled") {
          away.push({ staffId: sub.teacherId, startTime: x.startTime, endTime: x.endTime });
        }
        if (isNotHeld(sub?.status)) continue;
        const taken = sub && (COVER_TAKEN as readonly string[]).includes(sub.status) ? sub.staffId : null;
        const staffId = taken ?? x.staffId;
        if (staffId) classes.push({ staffId, startTime: x.startTime, endTime: x.endTime });
      }
      return [
        date,
        {
          classes,
          away,
          exams: exams.filter((x) => x.date === date).map(examBusy),
          leave: leave.filter(within(date)).map((x) => ({ staffId: x.staffId, halfDay: x.halfDay === 1, halfDaySlot: x.halfDaySlot })),
          absent: marks.filter((x) => x.date === date).map((x) => x.staffId),
          hospital: [...rotations, ...postings].filter(within(date)).flatMap((x) => (x.staffId ? [x.staffId] : [])),
          split,
        },
      ];
    }),
  );
}

/** A paper without a start time keeps its invigilators for the day, one without a length for three hours. */
function examBusy(x: { staffId: number; date: string | null; startTime: string | null; minutes: number | null }) {
  const at = paperTime(x) ?? { startTime: "00:00", endTime: "23:59" };
  return { staffId: x.staffId, date: x.date ?? "", startTime: at.startTime, endTime: at.endTime };
}

/** Everyone who can take a class. */
export function listCoverTeachers(exec: Exec = db) {
  return exec
    .select({ staffId: staff.staffId, name: staff.name, userId: staff.userId, email: staff.email, post: designation.title })
    .from(staff)
    .leftJoin(designation, eq(staff.designationId, designation.designationId))
    .where(and(eq(staff.status, "active"), inArray(staff.staffType, [...TEACHING_STAFF_TYPES])))
    .orderBy(asc(staff.name));
}

/** Who teaches each of these subjects, in any batch. */
async function subjectTeachers(courseIds: readonly number[], exec: Exec): Promise<Map<number, Set<number>>> {
  const out = new Map<number, Set<number>>();
  if (courseIds.length === 0) return out;
  const rows = await exec
    .selectDistinct({ courseId: curriculumCourse.courseId, staffId: offeringFaculty.staffId })
    .from(offeringFaculty)
    .innerJoin(courseOffering, eq(offeringFaculty.offeringId, courseOffering.offeringId))
    .innerJoin(curriculumCourse, eq(courseOffering.ccId, curriculumCourse.ccId))
    .where(
      and(
        inArray(curriculumCourse.courseId, [...new Set(courseIds)]),
        eq(offeringFaculty.isActive, 1),
        eq(courseOffering.isActive, 1),
      ),
    );
  for (const x of rows) out.set(x.courseId, (out.get(x.courseId) ?? new Set()).add(x.staffId));
  return out;
}

/** Without the substitute's own booking for this cover, which must not stand in its own way. */
export function dayWithout(day: CoverDay, x: Pick<CoverRow, "status" | "substituteId" | "startTime" | "endTime">): CoverDay {
  if (!isTaken(x.status) || !x.substituteId) return day;
  const at = day.classes.findIndex(
    (b) => b.staffId === x.substituteId && b.startTime === x.startTime && b.endTime === x.endTime,
  );
  return at < 0 ? day : { ...day, classes: day.classes.filter((_, i) => i !== at) };
}

/** For each of these covers: who is free, best first, and why the others aren't. */
export async function loadCandidates(rows: readonly CoverRow[]) {
  type Candidates = { free: FreeTeacher[]; busy: Record<number, string> };
  const out = new Map<number, Candidates>();
  if (rows.length === 0) return { people: [], of: out };
  const [people, teachers, days] = await Promise.all([
    listCoverTeachers(),
    subjectTeachers(rows.map((x) => x.courseId), db),
    loadCoverDays(rows.map((x) => x.date)),
  ]);
  for (const x of rows) {
    const day = dayWithout(days.get(x.date)!, x);
    const free = freeTeachers({
      cls: {
        startTime: x.startTime,
        endTime: x.endTime,
        teacherId: x.teacherId,
        saidNoId: x.status === "declined" ? x.substituteId : null,
      },
      people,
      subjectTeacherIds: teachers.get(x.courseId) ?? new Set(),
      day,
    });
    const busy: Candidates["busy"] = {};
    for (const p of people) {
      const why = p.staffId === x.teacherId ? null : whyNotFree(p.staffId, x, day);
      if (why) busy[p.staffId] = why;
    }
    out.set(x.subId, { free, busy });
  }
  return { people, of: out };
}

/** How many classes each teacher took or agreed to take for others in the running academic year. */
export async function countCoversTaken(today: string): Promise<Map<number, number>> {
  const [year] = await db
    .select({ from: academicYear.startDate, to: academicYear.endDate })
    .from(academicYear)
    .where(eq(academicYear.isCurrent, 1))
    .limit(1);
  const rows = await db
    .select({ staffId: substitution.substituteStaffId, n: count() })
    .from(substitution)
    .where(
      and(
        isNotNull(substitution.substituteStaffId),
        or(eq(substitution.status, "accepted"), and(eq(substitution.status, "assigned"), gte(substitution.subDate, today))),
        year?.from ? gte(substitution.subDate, year.from) : undefined,
        year?.to ? lte(substitution.subDate, year.to) : undefined,
      ),
    )
    .groupBy(substitution.substituteStaffId);
  return new Map(rows.flatMap((x) => (x.staffId ? [[x.staffId, Number(x.n)]] : [])));
}

// ---- Classes on a day --------------------------------------------------------------

/** Every taught class of the batches in the years not over, for asking cover by hand. */
export async function listClassesForCover(p: { batchIds?: readonly number[]; today: string }) {
  if (p.batchIds && p.batchIds.length === 0) return [];
  const rows = await db
    .select({
      slotId: timetableSlot.slotId,
      staffId: timetableSlot.staffId,
      staffName: staff.name,
      staffStatus: staff.status,
      dayOfWeek: timetableSlot.dayOfWeek,
      startTime: timetableSlot.startTime,
      endTime: timetableSlot.endTime,
      validFrom: timetableSlot.validFrom,
      validTo: timetableSlot.validTo,
      ayStart: academicYear.startDate,
      ayEnd: academicYear.endDate,
      title: course.title,
      ayId: courseOffering.ayId,
      batchId: courseOffering.batchId,
      batchName: batch.name,
      sectionId: timetableSlot.sectionId,
      sectionName: section.name,
    })
    .from(timetableSlot)
    .innerJoin(courseOffering, eq(timetableSlot.offeringId, courseOffering.offeringId))
    .innerJoin(academicYear, eq(courseOffering.ayId, academicYear.ayId))
    .innerJoin(curriculumCourse, eq(courseOffering.ccId, curriculumCourse.ccId))
    .innerJoin(course, eq(curriculumCourse.courseId, course.courseId))
    .innerJoin(batch, eq(courseOffering.batchId, batch.batchId))
    .leftJoin(section, eq(timetableSlot.sectionId, section.sectionId))
    .leftJoin(staff, eq(timetableSlot.staffId, staff.staffId))
    .where(
      and(
        eq(timetableSlot.isActive, 1),
        eq(courseOffering.isActive, 1),
        ne(timetableSlot.slotType, "free"),
        gte(academicYear.endDate, p.today),
        p.batchIds ? inArray(courseOffering.batchId, [...p.batchIds]) : undefined,
      ),
    )
    .orderBy(asc(timetableSlot.startTime));
  return rows.flatMap(({ validFrom, validTo, ayStart, ayEnd, ...x }) => {
    const v = effectiveValidity(validFrom, validTo, ayStart, ayEnd);
    if (v.validTo && v.validTo < p.today) return [];
    return [{ ...x, from: v.validFrom, to: v.validTo }];
  });
}

export type ClassForCover = Awaited<ReturnType<typeof listClassesForCover>>[number];

/** Weekly classes nobody takes: without a teacher, or with one who left. By batch and year. */
export function classesWithoutTeacher(classes: readonly ClassForCover[], today: string) {
  const out = new Map<string, { batchId: number; batchName: string; ayId: number; none: number; left: number }>();
  for (const x of classes) {
    // One that ends today has its follower on the week already; an extra class has a single day.
    if ((x.to && x.to <= today) || (x.from !== null && x.from === x.to)) continue;
    const left = x.staffId !== null && x.staffStatus !== "active";
    if (x.staffId !== null && !left) continue;
    const key = `${x.batchId}:${x.ayId}`;
    const at = out.get(key) ?? { batchId: x.batchId, batchName: x.batchName, ayId: x.ayId, none: 0, left: 0 };
    at[left ? "left" : "none"] += 1;
    out.set(key, at);
  }
  return [...out.values()].sort((a, b) => a.batchName.localeCompare(b.batchName));
}

// ---- Leave and absence -------------------------------------------------------------

/**
 * Closes the covers a cancelled leave opened: those to come, and earlier ones
 * nobody took. Tell the substitutes with tellCoversCancelled.
 */
export async function cancelCoversForLeave(tx: Tx, leaveId: number, today: string): Promise<CancelledCover[]> {
  const covers = await tx
    .select({ subId: substitution.subId, status: substitution.status, subDate: substitution.subDate })
    .from(substitution)
    .where(eq(substitution.leaveId, leaveId))
    .for("update");
  const ids = coversToCancel(covers, today);
  return ids.length === 0 ? [] : cancelCovers(tx, inArray(substitution.subId, ids));
}

/** Covers someone had taken for days they are now away themselves: they need somebody else. */
export async function releaseCoversOf(p: {
  staffId: number;
  from: string;
  to: string | null;
  /** Half-day leave frees only the covers in its half. */
  half?: { halfDay: boolean; halfDaySlot: string | null };
  userId: number;
}): Promise<number> {
  const split = await getHalfDaySplitTime();
  return withTransaction(async (tx) => {
    const rows = await tx
      .select({
        subId: substitution.subId,
        status: substitution.status,
        startTime: timetableSlot.startTime,
        endTime: timetableSlot.endTime,
      })
      .from(substitution)
      .innerJoin(timetableSlot, eq(substitution.slotId, timetableSlot.slotId))
      .where(
        and(
          eq(substitution.substituteStaffId, p.staffId),
          inArray(substitution.status, [...COVER_TAKEN]),
          gte(substitution.subDate, p.from),
          p.to ? lte(substitution.subDate, p.to) : undefined,
          stillToCome(),
        ),
      )
      .for("update");
    const mine = rows.filter((x) => !p.half || leaveCoversClass(p.half, x.startTime, x.endTime, split));
    for (const x of mine) {
      await tx
        .update(substitution)
        .set({ status: "open", substituteStaffId: null, decidedOn: null })
        .where(eq(substitution.subId, x.subId));
      await recordAudit(
        {
          userId: p.userId,
          action: "substitution.substitute_away",
          entityName: "substitution",
          entityId: x.subId,
          oldValue: { status: x.status, substituteStaffId: p.staffId },
          newValue: { status: "open", substituteStaffId: null },
        },
        tx,
      );
    }
    return mine.length;
  });
}

/**
 * Someone marked absent today: their classes not over yet, and not held already,
 * need a substitute. Returns how many are open because of it.
 */
export async function openCoversForAbsence(staffIds: readonly number[], userId: number): Promise<number> {
  const now = nowIndia();
  if (staffIds.length === 0) return 0;
  const [off, stops] = await Promise.all([listOffSpans(now.date, now.date), loadClassStops({ from: now.date, to: now.date })]);
  const rows = await db
    .select({
      slotId: timetableSlot.slotId,
      batchId: courseOffering.batchId,
      sectionId: timetableSlot.sectionId,
      staffId: timetableSlot.staffId,
      startTime: timetableSlot.startTime,
      endTime: timetableSlot.endTime,
      validFrom: timetableSlot.validFrom,
      validTo: timetableSlot.validTo,
      ayStart: academicYear.startDate,
      ayEnd: academicYear.endDate,
    })
    .from(timetableSlot)
    .innerJoin(courseOffering, eq(timetableSlot.offeringId, courseOffering.offeringId))
    .innerJoin(academicYear, eq(courseOffering.ayId, academicYear.ayId))
    .leftJoin(
      attendanceSession,
      and(
        eq(attendanceSession.slotId, timetableSlot.slotId),
        eq(attendanceSession.sessionDate, now.date),
        eq(attendanceSession.isActive, 1),
      ),
    )
    .where(
      and(
        inArray(timetableSlot.staffId, [...staffIds]),
        eq(timetableSlot.dayOfWeek, getIsoDayOfWeek(now.date)),
        eq(timetableSlot.isActive, 1),
        eq(courseOffering.isActive, 1),
        ne(timetableSlot.slotType, "free"),
        gt(timetableSlot.endTime, `${now.time}:00`),
        // Somebody already took this class today.
        isNull(attendanceSession.sessionId),
      ),
    );
  let opened = 0;
  for (const x of rows) {
    const v = effectiveValidity(x.validFrom, x.validTo, x.ayStart, x.ayEnd);
    if (!isDateWithinValidity(now.date, v.validFrom, v.validTo) || offFor(off, now.date, x.batchId) || whyStopped(stops, now.date, x)) continue;
    if (await openCover({ slotId: x.slotId, date: now.date, teacherId: x.staffId, reason: ABSENT_REASON, userId })) opened += 1;
  }
  return opened;
}

/** They came after all: closes what their absence opened today. */
export async function closeCoversForAbsence(tx: Tx, staffIds: readonly number[]): Promise<CancelledCover[]> {
  if (staffIds.length === 0) return [];
  const now = nowIndia();
  return cancelCovers(
    tx,
    and(
      inArray(substitution.originalStaffId, [...staffIds]),
      eq(substitution.subDate, now.date),
      eq(substitution.reason, ABSENT_REASON),
      gt(timetableSlot.endTime, `${now.time}:00`),
    ),
  );
}

/** Opens a request, or opens a closed one again. False when one is already running. */
export async function openCover(p: {
  slotId: number;
  date: string;
  teacherId: number | null;
  reason: string;
  userId: number;
  /** Also open again what was settled without a substitute. */
  reopenSettled?: boolean;
}): Promise<boolean> {
  return withTransaction(async (tx) => {
    const [cur] = await tx
      .select({ subId: substitution.subId, status: substitution.status })
      .from(substitution)
      .where(and(eq(substitution.slotId, p.slotId), eq(substitution.subDate, p.date)))
      .for("update");
    const closed = ["cancelled", ...(p.reopenSettled ? ["not_needed", ...COVER_NOT_HELD] : [])];
    if (cur && !closed.includes(cur.status)) return false;
    const values = {
      status: "open",
      leaveId: null,
      originalStaffId: p.teacherId,
      substituteStaffId: null,
      decidedOn: null,
      reason: p.reason.slice(0, 255),
    };
    let subId = cur?.subId;
    if (subId) await tx.update(substitution).set(values).where(eq(substitution.subId, subId));
    else {
      const [res] = await tx
        .insert(substitution)
        .values({ ...values, slotId: p.slotId, subDate: p.date, createdBy: p.userId });
      subId = Number(res.insertId);
    }
    await recordAudit(
      {
        userId: p.userId,
        action: "substitution.open",
        entityName: "substitution",
        entityId: subId,
        oldValue: cur ? { status: cur.status } : null,
        newValue: { slotId: p.slotId, subDate: p.date, reason: p.reason },
      },
      tx,
    );
    return true;
  });
}

// ---- Hospital and exam duty --------------------------------------------------------

/** How far ahead hospital and exam duty open requests. Opening the Substitute Teachers page adds the days that come nearer. */
const DUTY_DAYS_AHEAD = 30;
/** How far ahead approved leave opens requests. */
const LEAVE_DAYS_AHEAD = 180;
const NO_STOPS: ClassStops = { duty: NO_DUTY_DAYS, papers: [] };

/** Whether a class of the week is held on a day, going by the timetable, the calendar, hospital duty and papers. */
function isHeldOn(x: ClassForCover, date: string, off: readonly OffSpan[], stops: ClassStops): boolean {
  return (
    x.dayOfWeek === getIsoDayOfWeek(date) &&
    isDateWithinValidity(date, x.from, x.to) &&
    !offFor(off, date, x.batchId) &&
    !whyStopped(stops, date, { ...x, validFrom: x.from, validTo: x.to })
  );
}

/** Classes held at the time of a paper with their own teacher, for putting staff on exam duty. */
export async function listClassesDuring(papers: ReadonlyArray<{ date: string; startTime: string; endTime: string }>) {
  const today = nowIndia().date;
  const ahead = papers.filter((p) => p.date >= today);
  if (ahead.length === 0) return [];
  const dates = ahead.map((p) => p.date).sort();
  const [from, to] = [dates[0], dates[dates.length - 1]];
  const [classes, off, stops, covers] = await Promise.all([
    listClassesForCover({ today }),
    listOffSpans(from, to),
    loadClassStops({ from, to }),
    db
      .select({ slotId: substitution.slotId, date: substitution.subDate, status: substitution.status })
      .from(substitution)
      .where(and(gte(substitution.subDate, from), lte(substitution.subDate, to))),
  ]);
  const settled = new Set(covers.filter((x) => isTaken(x.status) || isNotHeld(x.status)).map((x) => `${x.slotId} ${x.date}`));
  return ahead.flatMap((p) =>
    classes
      .filter(
        (x) =>
          x.staffId !== null &&
          timesOverlap(x.startTime, x.endTime, p.startTime, p.endTime) &&
          !settled.has(`${x.slotId} ${p.date}`) &&
          isHeldOn(x, p.date, off, stops),
      )
      .map((x) => ({
        date: p.date,
        staffId: x.staffId!,
        startTime: x.startTime,
        endTime: x.endTime,
        label: `${x.title}, ${coverWhere(x)} ${coverTime(x)}`,
      })),
  );
}

/** " 2 classes of BSC Nursing 2024-2028 at that time are not held.", for a paper yet to come; "" when there are none. */
export async function classesAtPaper(scheduleId: number): Promise<string> {
  const today = nowIndia().date;
  const [row] = await db
    .select({
      batchId: exam.batchId,
      batchName: batch.name,
      kind: exam.kind,
      date: examSchedule.examDate,
      startTime: examSchedule.startTime,
      minutes: examSchedule.durationMin,
    })
    .from(examSchedule)
    .innerJoin(exam, eq(examSchedule.examId, exam.examId))
    .innerJoin(batch, eq(exam.batchId, batch.batchId))
    .where(and(eq(examSchedule.scheduleId, scheduleId), eq(examSchedule.isActive, 1)))
    .limit(1);
  const at = row && row.kind !== "supplementary" ? paperTime(row) : null;
  if (!at || at.date < today) return "";
  const [classes, off] = await Promise.all([listClassesForCover({ batchIds: [row.batchId], today }), listOffSpans(at.date, at.date)]);
  const n = classes.filter(
    (x) => isHeldOn(x, at.date, off, NO_STOPS) && timesOverlap(x.startTime, x.endTime, at.startTime, at.endTime),
  ).length;
  return n > 0 ? ` ${n} ${n === 1 ? "class" : "classes"} of ${row.batchName} at that time ${n === 1 ? "is" : "are"} not held.` : "";
}

/**
 * Puts the requests right after hospital duty, exam papers or exam duty changed: opens those for
 * classes whose teacher is at the hospital or on exam duty, and closes those for classes that are
 * not held any more, or whose teacher is there after all. Classes that are back get their requests
 * for leave again. Safe to run at any time.
 */
export async function followDuties(userId: number): Promise<{ opened: number; closed: number }> {
  const now = nowIndia();
  const until = addDaysIso(now.date, DUTY_DAYS_AHEAD);
  const requests = await db
    .select({
      subId: substitution.subId,
      slotId: substitution.slotId,
      date: substitution.subDate,
      status: substitution.status,
      leaveId: substitution.leaveId,
      reason: substitution.reason,
    })
    .from(substitution)
    .where(and(gte(substitution.subDate, now.date), ne(substitution.status, "cancelled")));
  const last = requests.reduce((d, x) => (x.date > d ? x.date : d), until);
  const [all, off, stops, hospital, examining] = await Promise.all([
    listClassesForCover({ today: now.date }),
    listOffSpans(now.date, last),
    loadClassStops({ from: now.date, to: last }),
    loadHospitalTeachers(now.date, last),
    loadExamDuties(now.date, last),
  ]);
  const duty = { hospital, exams: examining.map(examBusy) };
  const bySlot = new Map(all.map((x) => [x.slotId, x]));
  const reasonFor = (x: ClassForCover, date: string) =>
    dutyDuring(duty, date, { ...x, isExtra: isExtraClass({ validFrom: x.from, validTo: x.to }) });

  const close: Record<"stopped" | "back", number[]> = { stopped: [], back: [] };
  for (const x of requests) {
    const cls = bySlot.get(x.slotId);
    // Classes off the timetable are closed where they are taken off.
    if (!cls || isOver({ date: x.date, endTime: cls.endTime }, now)) continue;
    const held = isHeldOn(cls, x.date, off, stops);
    const how = requestToClose(x, { stopped: !held, duty: reasonFor(cls, x.date) });
    if (how) close[how].push(x.subId);
  }
  const ids = [...close.stopped, ...close.back];
  const gone =
    ids.length === 0
      ? { stopped: [], back: [] }
      : await withTransaction(async (tx) => {
          const res = {
            stopped: close.stopped.length > 0 ? await cancelCovers(tx, inArray(substitution.subId, close.stopped)) : [],
            back: close.back.length > 0 ? await cancelCovers(tx, inArray(substitution.subId, close.back)) : [],
          };
          for (const [how, list] of Object.entries(res)) {
            for (const x of list) {
              await recordAudit(
                {
                  userId,
                  action: "substitution.duty_changed",
                  entityName: "substitution",
                  entityId: x.subId,
                  newValue: { status: "cancelled", why: how === "stopped" ? "The class is not held" : "The teacher is there after all" },
                },
                tx,
              );
            }
          }
          return res;
        });
  await tellCoversCancelled(gone.stopped, "The class is not held");
  await tellCoversCancelled(gone.back, "The teacher is here after all");
  await tellClassesHeld(gone.back);

  const known = new Set(requests.filter((x) => !ids.includes(x.subId)).map((x) => `${x.slotId} ${x.date}`));
  const busy = new Set([...duty.hospital, ...duty.exams].map((x) => x.staffId));
  let opened = 0;
  if (busy.size > 0) {
    const theirs = all.filter((x) => x.staffId !== null && x.staffStatus === "active" && busy.has(x.staffId));
    // Who took attendance already was there.
    const held = new Set(
      (
        await db
          .select({ slotId: attendanceSession.slotId })
          .from(attendanceSession)
          .where(and(eq(attendanceSession.sessionDate, now.date), eq(attendanceSession.isActive, 1), isNotNull(attendanceSession.slotId)))
      ).map((x) => x.slotId),
    );
    for (let date = now.date; date <= until; date = addDaysIso(date, 1)) {
      for (const x of theirs) {
        if (known.has(`${x.slotId} ${date}`) || !isHeldOn(x, date, off, stops)) continue;
        if (isOver({ date, endTime: x.endTime }, now) || (date === now.date && held.has(x.slotId))) continue;
        const reason = reasonFor(x, date);
        if (reason && (await openCover({ slotId: x.slotId, date, teacherId: x.staffId, reason, userId }))) opened += 1;
      }
    }
  }
  // A class that is back, or whose teacher left the hospital, may still have its teacher on leave.
  const before = await countCoversToArrange();
  await syncAllOpenSubstitutionsInWindow(now.date, addDaysIso(now.date, LEAVE_DAYS_AHEAD), userId);
  opened += Math.max(0, (await countCoversToArrange()) - before);
  return { opened, closed: ids.length };
}

/** `followDuties` in words, to put behind the message of what was saved. */
export async function followDutiesText(userId: number): Promise<string> {
  const { opened, closed } = await followDuties(userId);
  return [
    opened > 0 ? ` ${opened} ${opened === 1 ? "class needs" : "classes need"} a substitute.` : "",
    closed > 0 ? ` ${closed} substitute ${closed === 1 ? "request" : "requests"} no longer needed.` : "",
  ].join("");
}

// ---- Telling people ----------------------------------------------------------------

function byPerson(rows: readonly CoverRow[], who: (x: CoverRow) => number | null): Map<number, CoverRow[]> {
  const out = new Map<number, CoverRow[]>();
  for (const x of rows) {
    const id = who(x);
    if (id) out.set(id, [...(out.get(id) ?? []), x]);
  }
  return out;
}

const several = (n: number, one: string, many: string) => (n === 1 ? one : many.replace("#", String(n)));

export async function tellAsked(rows: readonly CoverRow[], byUserId: number, agreed: boolean) {
  for (const [userId, list] of byPerson(rows, (x) => x.substituteUserId)) {
    if (userId === byUserId) continue;
    await sendUpdate([userId], {
      kind: "cover.asked",
      title: agreed
        ? several(list.length, "You take a class", "You take # classes")
        : several(list.length, "Can you take a class?", "Can you take # classes?"),
      body: coverLines(list),
      link: MY_COVERS,
    });
  }
}

/** The teacher who is away hears who takes their classes. */
export async function tellTeacherAway(rows: readonly CoverRow[], byUserId: number) {
  for (const [userId, list] of byPerson(rows, (x) => x.teacherUserId)) {
    if (userId === byUserId) continue;
    const names = [...new Set(list.map((x) => x.substituteName).filter(Boolean))];
    await sendUpdate([userId], {
      kind: "cover.accepted",
      title: names.length === 1 ? several(list.length, `${names[0]} takes your class`, `${names[0]} takes # of your classes`) : "Your classes are covered",
      body: coverLines(list),
      link: MY_COVERS,
    });
  }
}

/** Whoever asked hears the answer. */
export async function tellAsker(rows: readonly CoverRow[], p: { yes: boolean; note: string | null; byUserId: number }) {
  if (rows.length === 0) return;
  const asked = await db
    .select({ subId: auditLog.entityId, userId: auditLog.userId })
    .from(auditLog)
    .where(
      and(
        eq(auditLog.entityName, "substitution"),
        inArray(auditLog.entityId, rows.map((x) => String(x.subId))),
        eq(auditLog.action, "substitution.assign"),
      ),
    )
    .orderBy(asc(auditLog.logId));
  const askerOf = new Map(asked.map((x) => [Number(x.subId), x.userId]));
  for (const [userId, list] of byPerson(rows, (x) => askerOf.get(x.subId) ?? null)) {
    if (userId === p.byUserId) continue;
    const name = list[0].substituteName ?? "The substitute";
    await sendUpdate([userId], {
      kind: p.yes ? "cover.accepted" : "cover.declined",
      title: p.yes
        ? several(list.length, `${name} takes the class`, `${name} takes # classes`)
        : several(list.length, `${name} can't take the class`, `${name} can't take # classes`),
      body: [p.note, coverLines(list)].filter(Boolean).join(". "),
      link: absencePath(list[0].teacherId),
    });
  }
}

/** Logins of the students of a class. */
export async function listClassStudentUsers(p: { batchId: number; ayId: number; sectionId: number | null }) {
  const rows = await db
    .select({ userId: student.userId })
    .from(enrollment)
    .innerJoin(student, eq(enrollment.studentId, student.studentId))
    .where(
      and(
        eq(enrollment.batchId, p.batchId),
        eq(enrollment.ayId, p.ayId),
        eq(enrollment.status, "active"),
        p.sectionId ? eq(enrollment.sectionId, p.sectionId) : undefined,
      ),
    );
  return rows.map((x) => x.userId);
}

/** Classes that had been called off are on again, now that their teacher is back. */
export async function tellClassesHeld(covers: readonly CancelledCover[]) {
  for (const x of covers) {
    if (x.calledOffFor) {
      await tellStudents({ ...x.calledOffFor, title: x.courseTitle, date: x.subDate, startTime: x.startTime }, true);
    }
  }
}

type ToldClass = Pick<CoverRow, "batchId" | "ayId" | "sectionId" | "title" | "date" | "startTime">;

/** Students hear that classes are not held, or are on after all: one message for each class of students. */
export async function tellStudents(list: ToldClass | readonly ToldClass[], held: boolean) {
  const groups = new Map<string, ToldClass[]>();
  for (const x of [list].flat() as ToldClass[]) {
    const key = `${x.batchId}:${x.ayId}:${x.sectionId ?? ""}`;
    groups.set(key, [...(groups.get(key) ?? []), x]);
  }
  for (const rows of groups.values()) {
    const [x] = rows;
    const what = held ? "will be held" : "not held";
    await sendUpdate(await listClassStudentUsers(x), {
      kind: held ? "class.extra" : "class.cancelled",
      title: rows.length === 1 ? `Class ${what}: ${x.title}` : `${rows.length} classes ${what}`,
      body:
        rows.length === 1
          ? `${coverDay(x.date)} at ${formatTimeShort(x.startTime)}`
          : shorten(rows.map((y) => `${y.title}, ${coverDay(y.date)} at ${formatTimeShort(y.startTime)}`)),
      link: `/academics/student-timetable?date=${x.date}`,
    });
  }
}

/** Covers of the days from `from` until yesterday, whatever became of them. */
export const earlier = (from: string, today: string): SQL => and(gte(substitution.subDate, from), lt(substitution.subDate, today))!;
