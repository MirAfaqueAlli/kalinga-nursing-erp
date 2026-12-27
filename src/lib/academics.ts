import { and, asc, desc, eq, gte, inArray, lte, notInArray, sql } from "drizzle-orm";

import type { Tx } from "@/db";
import { db, withTransaction } from "@/db";
import {
  academicYear,
  batch,
  course,
  courseOffering,
  curriculumCourse,
  enrollment,
  institution,
  masterValue,
  offeringFaculty,
  programme,
  section,
  staff,
  staffLeave,
  student,
  substitution,
  timetableSlot,
} from "@/db/schema";
import { offFor } from "@/lib/academic-calendar-rules";
import { listOffSpans } from "@/lib/days-off";
import { loadClassStops } from "@/lib/duty-days";
import { whyStopped } from "@/lib/duty-days-rules";
import {
  getApprovedLeaveRanges,
  todayKolkataIso,
} from "@/lib/leave";
import { getSetting } from "@/lib/settings";
import { COVER_TAKEN, isNotHeld, needsCover } from "@/lib/class-cover-rules";
import { formatIndiaDate } from "@/lib/leave-rules";
import { isExtraClass } from "@/lib/timetable-grid-rules";
import {
  addDaysIso,
  DEFAULT_HALF_DAY_SPLIT,
  detectSlotClashes,
  effectiveValidity,
  formatTimeShort,
  getIsoDayOfWeek,
  isDateWithinValidity,
  leaveCoversClass,
  listIsoDatesBetween,
  timesOverlap,
  validityIsEmpty,
  type ExistingTimetableSlotInfo,
  type TimetableClash,
  type TimetableSlotCheckTarget,
} from "@/lib/timetable-rules";

export * from "@/lib/timetable-rules";

export type SectionEnrollmentItemDTO = {
  enrollmentId: number;
  studentId: number;
  admissionNo: string;
  name: string;
  rollNo: string | null;
  yearNo: number;
  semesterNo: number | null;
  isHosteller: boolean;
  status: string;
  photoUrl: string | null;
  /** The day the student joined the college. */
  admissionDate: string | null;
};

/**
 * Exported service function (for C8 attendance, C7 sections & materials):
 * returns all active student enrollments in `sectionId`, ordered by roll_no / name.
 */
export async function getSectionEnrollments(
  sectionId: number,
): Promise<SectionEnrollmentItemDTO[]> {
  const rows = await db
    .select({
      enrollmentId: enrollment.enrollmentId,
      studentId: student.studentId,
      admissionNo: student.admissionNo,
      name: student.name,
      rollNo: enrollment.rollNo,
      yearNo: enrollment.yearNo,
      semesterNo: enrollment.semesterNo,
      isHosteller: enrollment.isHosteller,
      status: enrollment.status,
      photoUrl: student.photoUrl,
      admissionDate: student.admissionDate,
    })
    .from(enrollment)
    .innerJoin(student, eq(enrollment.studentId, student.studentId))
    .where(
      and(eq(enrollment.sectionId, sectionId), eq(enrollment.status, "active")),
    )
    .orderBy(asc(enrollment.rollNo), asc(student.name));

  return rows.map((r) => ({
    ...r,
    isHosteller: r.isHosteller === 1,
  }));
}

/**
 * Returns active student enrollments for a batch (optionally scoped to `ayId`),
 * used when divisions/sections are not used.
 */
export async function getBatchEnrollments(
  batchId: number,
  ayId?: number,
): Promise<SectionEnrollmentItemDTO[]> {
  const conds = [eq(enrollment.batchId, batchId), eq(enrollment.status, "active")];
  if (ayId != null) conds.push(eq(enrollment.ayId, ayId));

  const rows = await db
    .select({
      enrollmentId: enrollment.enrollmentId,
      studentId: student.studentId,
      admissionNo: student.admissionNo,
      name: student.name,
      rollNo: enrollment.rollNo,
      yearNo: enrollment.yearNo,
      semesterNo: enrollment.semesterNo,
      isHosteller: enrollment.isHosteller,
      status: enrollment.status,
      photoUrl: student.photoUrl,
      admissionDate: student.admissionDate,
    })
    .from(enrollment)
    .innerJoin(student, eq(enrollment.studentId, student.studentId))
    .where(and(...conds))
    .orderBy(asc(enrollment.rollNo), asc(student.name));

  return rows.map((r) => ({
    ...r,
    isHosteller: r.isHosteller === 1,
  }));
}

/**
 * Resolves active enrollments for a course offering (by its `batchId` + `ayId`,
 * optionally narrowed to `sectionId` when the slot belongs to a specific section).
 */
export async function getOfferingEnrollments(
  offeringId: number,
  sectionId?: number | null,
): Promise<SectionEnrollmentItemDTO[]> {
  if (sectionId != null) {
    return getSectionEnrollments(sectionId);
  }
  const off = await db
    .select({ batchId: courseOffering.batchId, ayId: courseOffering.ayId })
    .from(courseOffering)
    .where(eq(courseOffering.offeringId, offeringId))
    .limit(1);
  if (off.length === 0) return [];
  return getBatchEnrollments(off[0].batchId, off[0].ayId);
}

type Executor = typeof db | Tx;

/**
 * Serializes every timetable write. Clash checks read all slots of a weekday
 * across batches (faculty clashes cross batches), so two saves must
 * not check at the same time. The lock is the institution row and ends with
 * the transaction.
 */
export async function lockTimetable(tx: Tx): Promise<void> {
  await tx.select({ id: institution.institutionId }).from(institution).for("update");
}

/** Time that splits the day for half-day leave (setting, HH:MM). */
export async function getHalfDaySplitTime(): Promise<string> {
  const v = await getSetting<string>("academics.half_day_split_time", DEFAULT_HALF_DAY_SPLIT);
  return typeof v === "string" && /^\d{2}:\d{2}$/.test(v) ? v : DEFAULT_HALF_DAY_SPLIT;
}

/** Approved leaves between two dates; gives those of one date, by staff member. */
async function getApprovedLeavesByDate(from: string, to: string) {
  const rows = await db
    .select({
      staffId: staffLeave.staffId,
      fromDate: staffLeave.fromDate,
      toDate: staffLeave.toDate,
      halfDay: staffLeave.halfDay,
      halfDaySlot: staffLeave.halfDaySlot,
    })
    .from(staffLeave)
    .where(and(eq(staffLeave.status, "approved"), lte(staffLeave.fromDate, to), gte(staffLeave.toDate, from)));
  return (dateIso: string) => {
    const byStaff = new Map<number, { halfDay: boolean; halfDaySlot: string | null }[]>();
    for (const r of rows) {
      if (r.fromDate > dateIso || r.toDate < dateIso) continue;
      const list = byStaff.get(r.staffId) ?? [];
      list.push({ halfDay: r.halfDay === 1, halfDaySlot: r.halfDaySlot });
      byStaff.set(r.staffId, list);
    }
    return byStaff;
  };
}

function onLeaveForClass(
  leaves: Map<number, { halfDay: boolean; halfDaySlot: string | null }[]>,
  staffId: number,
  startTime: string,
  endTime: string,
  split: string,
): boolean {
  return (leaves.get(staffId) ?? []).some((l) => leaveCoversClass(l, startTime, endTime, split));
}

/**
 * Clash check for a new or changed slot. Slots only count inside their
 * offering's academic year, so last year's timetable never blocks this year's.
 */
export async function checkTimetableSlotClashes(
  candidate: TimetableSlotCheckTarget & { offeringId?: number },
  exec: Executor = db,
) {
  let target = candidate;
  if (candidate.offeringId != null) {
    const ay = await exec
      .select({ start: academicYear.startDate, end: academicYear.endDate, label: academicYear.label })
      .from(courseOffering)
      .innerJoin(academicYear, eq(courseOffering.ayId, academicYear.ayId))
      .where(eq(courseOffering.offeringId, candidate.offeringId))
      .limit(1);
    if (ay[0]) {
      const eff = effectiveValidity(candidate.validFrom, candidate.validTo, ay[0].start, ay[0].end);
      if (validityIsEmpty(eff)) {
        return {
          hasClash: true,
          clashes: [
            {
              kind: "section" as const,
              conflictingSlotId: 0,
              message: `These dates fall outside ${ay[0].label}.`,
            },
          ],
        };
      }
      if (!(candidate.validFrom && candidate.validTo && candidate.validTo < candidate.validFrom)) {
        target = { ...candidate, ...eff };
      }
    }
  }

  const rows = await exec
    .select({
      slotId: timetableSlot.slotId,
      offeringId: timetableSlot.offeringId,
      batchId: courseOffering.batchId,
      sectionId: timetableSlot.sectionId,
      staffId: timetableSlot.staffId,
      dayOfWeek: timetableSlot.dayOfWeek,
      startTime: timetableSlot.startTime,
      endTime: timetableSlot.endTime,
      validFrom: timetableSlot.validFrom,
      validTo: timetableSlot.validTo,
      isActive: timetableSlot.isActive,
      sectionName: section.name,
      batchName: batch.name,
      courseCode: course.code,
      courseTitle: course.title,
      staffName: staff.name,
      ayStart: academicYear.startDate,
      ayEnd: academicYear.endDate,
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
        eq(timetableSlot.dayOfWeek, candidate.dayOfWeek),
        eq(timetableSlot.isActive, 1),
        // The classes of a removed subject are not held, so they block nothing.
        eq(courseOffering.isActive, 1),
      ),
    );

  const existing: ExistingTimetableSlotInfo[] = rows.map((r) => ({
    slotId: r.slotId,
    batchId: r.batchId,
    sectionId: r.sectionId,
    staffId: r.staffId,
    dayOfWeek: r.dayOfWeek,
    startTime: r.startTime,
    endTime: r.endTime,
    ...effectiveValidity(r.validFrom, r.validTo, r.ayStart, r.ayEnd),
    isActive: r.isActive === 1,
    sectionLabel: r.sectionName
      ? `${r.batchName}, Section ${r.sectionName}`
      : r.batchName,
    courseLabel: `${r.courseCode} ${r.courseTitle}`,
    staffName: r.staffName,
  }));

  const { clashes } = detectSlotClashes(target, existing);
  // Days on which the teacher takes someone else's class at that time.
  clashes.push(...(await coversInTheWay(target, exec)));
  return { hasClash: clashes.length > 0, clashes };
}

/** Covers a teacher was asked to take, or agreed to, at the time of a weekly class. */
async function coversInTheWay(target: TimetableSlotCheckTarget, exec: Executor): Promise<TimetableClash[]> {
  if (target.staffId == null) return [];
  const today = todayKolkataIso();
  const from = target.validFrom && target.validFrom > today ? target.validFrom : today;
  const [taken, own] = await Promise.all([
    exec
      .select({
        slotId: substitution.slotId,
        date: substitution.subDate,
        startTime: timetableSlot.startTime,
        endTime: timetableSlot.endTime,
        title: course.title,
        batchName: batch.name,
        name: staff.name,
      })
      .from(substitution)
      .innerJoin(timetableSlot, eq(substitution.slotId, timetableSlot.slotId))
      .innerJoin(courseOffering, eq(timetableSlot.offeringId, courseOffering.offeringId))
      .innerJoin(curriculumCourse, eq(courseOffering.ccId, curriculumCourse.ccId))
      .innerJoin(course, eq(curriculumCourse.courseId, course.courseId))
      .innerJoin(batch, eq(courseOffering.batchId, batch.batchId))
      .innerJoin(staff, eq(substitution.substituteStaffId, staff.staffId))
      .where(
        and(
          eq(substitution.substituteStaffId, target.staffId),
          inArray(substitution.status, [...COVER_TAKEN]),
          gte(substitution.subDate, from),
          target.validTo ? lte(substitution.subDate, target.validTo) : undefined,
        ),
      )
      .orderBy(asc(substitution.subDate)),
    // Days on which someone else takes this very class, or it is not held, so its teacher is free.
    target.slotId != null
      ? exec
          .select({ date: substitution.subDate })
          .from(substitution)
          .where(
            and(
              eq(substitution.slotId, target.slotId),
              eq(substitution.originalStaffId, target.staffId),
              notInArray(substitution.status, ["cancelled", "not_needed"]),
              gte(substitution.subDate, from),
            ),
          )
      : Promise.resolve([]),
  ]);
  const inTheWay = taken.filter(
    (x) =>
      x.slotId !== target.slotId &&
      getIsoDayOfWeek(x.date) === target.dayOfWeek &&
      !own.some((o) => o.date === x.date) &&
      timesOverlap(target.startTime, target.endTime, x.startTime, x.endTime),
  );
  if (inTheWay.length === 0) return [];
  const [x] = inTheWay;
  return [
    {
      kind: "faculty",
      conflictingSlotId: x.slotId,
      message:
        `${x.name} is the substitute for ${x.title} (${x.batchName}) on ${formatIndiaDate(x.date)}, ${formatTimeShort(x.startTime)}–${formatTimeShort(x.endTime)}` +
        `${inTheWay.length > 1 ? `, and on ${inTheWay.length - 1} more ${inTheWay.length === 2 ? "day" : "days"}` : ""}. Choose someone else in Substitute Teachers first.`,
    },
  ];
}

export type ScheduledSlotForDateDTO = {
  slotId: number;
  offeringId: number;
  ayId: number;
  courseId: number;
  courseCode: string;
  courseTitle: string;
  sectionId: number | null;
  sectionName: string | null;
  batchId: number;
  batchName: string;
  programmeName: string;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  /** "theory", "lab", "free"… */
  slotType: string | null;
  slotTypeLabel: string;
  originalStaffId: number | null;
  originalStaffName: string | null;
  effectiveStaffId: number | null;
  effectiveStaffName: string | null;
  substitutionId: number | null;
  substitutionStatus: string | null;
  isSubstituteAssignment: boolean;
  isOriginalOnLeave: boolean;
  /** The teacher is away or cover was asked for, and nobody has it yet. */
  needsCover: boolean;
  /** Nobody could take it, or it was called off. */
  isNotHeld: boolean;
  /** Said when it was called off; null when its teacher was away. */
  notHeldReason: string | null;
  isSuppressedByHoliday: boolean;
  /** Held on this day only, outside the normal week. */
  isExtra: boolean;
  holidayTitle: string | null;
};

export type BatchOff = {
  batchId: number;
  batchName: string;
  /** Only this section is off; null: the whole batch. */
  sectionName: string | null;
  title: string;
  /** False: only the classes at the time of a paper. */
  wholeDay: boolean;
  /** The classes that are not held. */
  classes: Array<
    Pick<ScheduledSlotForDateDTO, "slotId" | "offeringId" | "courseTitle" | "startTime" | "endTime" | "slotType" | "slotTypeLabel" | "sectionName"> & {
      staffIds: Array<number | null>;
    }
  >;
};

export type DaySchedule = {
  date: string;
  dayOfWeek: number;
  isHoliday: boolean;
  holidayTitle: string | null;
  slots: ScheduledSlotForDateDTO[];
  /** Batches (or a section of one) that would have had these classes, but have none on this day. */
  batchesOff: BatchOff[];
};

type ScheduleTarget = { batchId?: number; sectionId?: number | null; staffId?: number; ayId?: number };

/**
 * Exported service function (for C7 views, C8 attendance):
 * returns classes scheduled for `batchId`, `sectionId`, or `staffId` on `dateIso` (`YYYY-MM-DD`).
 * Leaves out classes of a batch, or of everyone, on days without classes (also when all of a
 * batch or section are on hospital duty) or at the time of an exam paper, and overlays
 * active accepted/assigned substitutions and staff leave flags.
 * Whole-batch slots (`sectionId IS NULL`) automatically match all sections in that batch.
 */
export async function getSlotsForDate(target: ScheduleTarget, dateIso: string): Promise<DaySchedule> {
  return (await getSlotsForDates(target, [dateIso]))[0];
}

/** `getSlotsForDate` for several days at once, in the order given. */
export async function getSlotsForDates(target: ScheduleTarget, dates: readonly string[]): Promise<DaySchedule[]> {
  if (dates.length === 0) return [];
  const sorted = [...dates].sort();
  const [first, last] = [sorted[0], sorted[sorted.length - 1]];
  const [off, stops] = await Promise.all([listOffSpans(first, last), loadClassStops({ from: first, to: last })]);

  let resolvedBatchId = target.batchId;
  if (resolvedBatchId == null && target.sectionId != null) {
    const secRow = await db
      .select({ batchId: section.batchId })
      .from(section)
      .where(eq(section.sectionId, target.sectionId))
      .limit(1);
    resolvedBatchId = secRow[0]?.batchId;
  }
  const empty = (dateIso: string): DaySchedule => {
    // Of the whole college, or of the one batch asked for.
    const holiday = offFor(off, dateIso, resolvedBatchId ?? null);
    return {
      date: dateIso,
      dayOfWeek: getIsoDayOfWeek(dateIso),
      isHoliday: holiday !== null,
      holidayTitle: holiday,
      slots: [],
      batchesOff: [],
    };
  };
  const open = dates.filter((d) => !empty(d).isHoliday);
  if (open.length === 0) return dates.map(empty);

  const slotRows = await db
    .select({
      slotId: timetableSlot.slotId,
      offeringId: timetableSlot.offeringId,
      ayId: courseOffering.ayId,
      courseId: course.courseId,
      courseCode: course.code,
      courseTitle: course.title,
      sectionId: timetableSlot.sectionId,
      sectionName: section.name,
      batchId: batch.batchId,
      batchName: batch.name,
      programmeName: programme.name,
      staffId: timetableSlot.staffId,
      staffName: staff.name,
      dayOfWeek: timetableSlot.dayOfWeek,
      startTime: timetableSlot.startTime,
      endTime: timetableSlot.endTime,
      slotType: timetableSlot.slotType,
      slotTypeLabel: masterValue.label,
      validFrom: timetableSlot.validFrom,
      validTo: timetableSlot.validTo,
      ayStart: academicYear.startDate,
      ayEnd: academicYear.endDate,
    })
    .from(timetableSlot)
    .innerJoin(courseOffering, eq(timetableSlot.offeringId, courseOffering.offeringId))
    .innerJoin(academicYear, eq(courseOffering.ayId, academicYear.ayId))
    .innerJoin(curriculumCourse, eq(courseOffering.ccId, curriculumCourse.ccId))
    .innerJoin(course, eq(curriculumCourse.courseId, course.courseId))
    .innerJoin(batch, eq(courseOffering.batchId, batch.batchId))
    .innerJoin(programme, eq(batch.programmeId, programme.programmeId))
    .leftJoin(section, eq(timetableSlot.sectionId, section.sectionId))
    .leftJoin(staff, eq(timetableSlot.staffId, staff.staffId))
    .leftJoin(masterValue, eq(timetableSlot.slotTypeId, masterValue.valueId))
    .where(
      and(
        inArray(timetableSlot.dayOfWeek, [...new Set(open.map(getIsoDayOfWeek))]),
        eq(timetableSlot.isActive, 1),
        eq(courseOffering.isActive, 1),
      ),
    )
    .orderBy(asc(timetableSlot.startTime));

  const validOn = (dateIso: string) =>
    slotRows.filter((s) => {
      if (s.dayOfWeek !== getIsoDayOfWeek(dateIso)) return false;
      const eff = effectiveValidity(s.validFrom, s.validTo, s.ayStart, s.ayEnd);
      return isDateWithinValidity(dateIso, eff.validFrom, eff.validTo);
    });
  const slotIds = [...new Set(open.flatMap((d) => validOn(d).map((s) => s.slotId)))];
  if (slotIds.length === 0) return dates.map(empty);

  const subRows = await db
    .select({
      subId: substitution.subId,
      slotId: substitution.slotId,
      subDate: substitution.subDate,
      substituteStaffId: substitution.substituteStaffId,
      substituteStaffName: staff.name,
      status: substitution.status,
      reason: substitution.reason,
    })
    .from(substitution)
    .leftJoin(staff, eq(substitution.substituteStaffId, staff.staffId))
    .where(
      and(
        inArray(substitution.slotId, slotIds),
        inArray(substitution.subDate, open),
      ),
    );
  const subBySlot = new Map(subRows.map((sub) => [`${sub.slotId}|${sub.subDate}`, sub]));

  // Leave of the original faculty, half-day aware
  const [leavesOn, split] = await Promise.all([getApprovedLeavesByDate(first, last), getHalfDaySplitTime()]);

  return dates.map((dateIso) => {
    const day = empty(dateIso);
    if (day.isHoliday) return day;
    const leavesOnDate = leavesOn(dateIso);
    const result: ScheduledSlotForDateDTO[] = [];
    const batchesOff = new Map<string, BatchOff>();
    for (const s of validOn(dateIso)) {
      if (target.ayId != null && s.ayId !== target.ayId) {
        continue;
      }
      if (resolvedBatchId != null && s.batchId !== resolvedBatchId) {
        continue;
      }
      if (
        target.sectionId != null &&
        s.sectionId !== null &&
        s.sectionId !== target.sectionId
      ) {
        continue;
      }

      const sub = subBySlot.get(`${s.slotId}|${dateIso}`);
      const activeCover =
        sub && (sub.status === "assigned" || sub.status === "accepted")
          ? sub
          : null;

      const effectiveStaffId = activeCover?.substituteStaffId ?? s.staffId;
      const effectiveStaffName = activeCover?.substituteStaffName ?? s.staffName;

      if (target.staffId != null) {
        const matchesOriginal = s.staffId === target.staffId;
        const matchesCover = activeCover?.substituteStaffId === target.staffId;
        if (!matchesOriginal && !matchesCover) continue;
      }
      const closed = offFor(off, dateIso, s.batchId);
      const why = closed ? { title: closed, wholeDay: true } : whyStopped(stops, dateIso, s);
      if (why) {
        const wholeBatch = closed || !why.wholeDay || stops.duty(dateIso, s.batchId, null);
        const sectionName = wholeBatch ? null : s.sectionName;
        const key = `${s.batchId} ${sectionName ?? ""} ${why.title}`;
        const own = batchesOff.get(key) ?? { batchId: s.batchId, batchName: s.batchName, sectionName, ...why, classes: [] };
        own.classes.push({
          slotId: s.slotId,
          offeringId: s.offeringId,
          courseTitle: s.courseTitle,
          startTime: s.startTime,
          endTime: s.endTime,
          slotType: s.slotType,
          slotTypeLabel: s.slotTypeLabel ?? s.slotType ?? "Theory",
          sectionName: s.sectionName,
          staffIds: [effectiveStaffId, s.staffId],
        });
        batchesOff.set(key, own);
        continue;
      }

      result.push({
        slotId: s.slotId,
        offeringId: s.offeringId,
        ayId: s.ayId,
        courseId: s.courseId,
        courseCode: s.courseCode,
        courseTitle: s.courseTitle,
        sectionId: s.sectionId,
        sectionName: s.sectionName,
        batchId: s.batchId,
        batchName: s.batchName,
        programmeName: s.programmeName,
        dayOfWeek: s.dayOfWeek,
        startTime: s.startTime,
        endTime: s.endTime,
        slotType: s.slotType,
        slotTypeLabel: s.slotTypeLabel ?? s.slotType ?? "Theory",
        originalStaffId: s.staffId,
        originalStaffName: s.staffName,
        effectiveStaffId,
        effectiveStaffName,
        substitutionId: sub?.subId ?? null,
        substitutionStatus: sub?.status ?? null,
        isSubstituteAssignment:
          target.staffId != null && activeCover?.substituteStaffId === target.staffId,
        needsCover: needsCover({
          teacherAway:
            s.staffId != null && onLeaveForClass(leavesOnDate, s.staffId, s.startTime, s.endTime, split),
          status: sub?.status,
        }),
        isNotHeld: isNotHeld(sub?.status),
        notHeldReason: sub?.status === "called_off" ? sub.reason : null,
        isOriginalOnLeave:
          s.staffId != null ? onLeaveForClass(leavesOnDate, s.staffId, s.startTime, s.endTime, split) : false,
        isSuppressedByHoliday: false,
        isExtra: isExtraClass(s),
        holidayTitle: null,
      });
    }

    return { ...day, slots: result, batchesOff: [...batchesOff.values()] };
  });
}

/**
 * Opens a cover request for every class `staffId` misses through approved
 * leave in `[fromDate, toDate]`: classes on holidays, outside the slot's
 * academic year, or outside the half of a half-day leave are skipped.
 * Idempotent on `(slot_id, sub_date)`; a cover cancelled with an earlier leave
 * is re-opened for the new one.
 */
export async function syncOpenSubstitutionsForStaffLeave(
  params: {
    staffId: number;
    fromDate: string;
    toDate: string;
    leaveId?: number | null;
    actorUserId?: number | null;
  },
  externalTx?: Tx,
): Promise<{ createdOrUpdated: number }> {
  const ranges = (await getApprovedLeaveRanges(params.staffId, params.fromDate, params.toDate)).filter(
    (r) => params.leaveId == null || r.leaveId === params.leaveId,
  );
  if (ranges.length === 0) return { createdOrUpdated: 0 };
  const split = await getHalfDaySplitTime();

  const run = async (tx: Tx) => {
    const [slots, off, stops] = await Promise.all([
      tx
        .select({
          slotId: timetableSlot.slotId,
          batchId: courseOffering.batchId,
          sectionId: timetableSlot.sectionId,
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
            eq(timetableSlot.staffId, params.staffId),
            eq(timetableSlot.isActive, 1),
            eq(courseOffering.isActive, 1),
          ),
        ),
      listOffSpans(params.fromDate, params.toDate, tx),
      loadClassStops({ from: params.fromDate, to: params.toDate }, tx),
    ]);

    if (slots.length === 0) return { createdOrUpdated: 0 };

    let count = 0;
    for (const r of ranges) {
      // Everyone asked reads this: neither the kind of leave nor its reason.
      const reasonText = "On leave";
      for (const dateIso of listIsoDatesBetween(r.clippedFrom, r.clippedTo)) {
        const dow = getIsoDayOfWeek(dateIso);
        for (const s of slots) {
          if (s.dayOfWeek !== dow) continue;
          const eff = effectiveValidity(s.validFrom, s.validTo, s.ayStart, s.ayEnd);
          if (!isDateWithinValidity(dateIso, eff.validFrom, eff.validTo)) continue;
          if (!leaveCoversClass(r, s.startTime, s.endTime, split)) continue;
          if (offFor(off, dateIso, s.batchId) || whyStopped(stops, dateIso, s)) continue;

          // One statement, no read first (concurrent syncs must not deadlock):
          // a new row is inserted; a cover cancelled with an earlier leave is
          // re-opened for this one; a manual cover gets this leave attached;
          // a live cover is left alone. MySQL applies the assignments left to
          // right, so `status` must stay last: the others read the old status.
          const wasCancelled = sql`${substitution.status} = 'cancelled'`;
          await tx
            .insert(substitution)
            .values({
              slotId: s.slotId,
              subDate: dateIso,
              leaveId: r.leaveId,
              originalStaffId: params.staffId,
              substituteStaffId: null,
              status: "open",
              reason: reasonText,
              createdBy: params.actorUserId ?? null,
            })
            .onDuplicateKeyUpdate({
              set: {
                leaveId: sql`IF(${wasCancelled}, VALUES(leave_id), COALESCE(${substitution.leaveId}, VALUES(leave_id)))`,
                originalStaffId: sql`IF(${wasCancelled}, VALUES(original_staff_id), COALESCE(${substitution.originalStaffId}, VALUES(original_staff_id)))`,
                substituteStaffId: sql`IF(${wasCancelled}, NULL, ${substitution.substituteStaffId})`,
                decidedOn: sql`IF(${wasCancelled}, NULL, ${substitution.decidedOn})`,
                reason: sql`IF(${wasCancelled}, VALUES(reason), ${substitution.reason})`,
                status: sql`IF(${wasCancelled}, 'open', ${substitution.status})`,
              },
            });
          count += 1;
        }
      }
    }

    return { createdOrUpdated: count };
  };

  return externalTx ? run(externalTx) : withTransaction(run);
}

/**
 * Scans all approved staff leaves intersecting `[fromDate, toDate]` (default
 * today and tomorrow) and ensures open substitution rows exist for uncovered slots.
 */
export async function syncAllOpenSubstitutionsInWindow(
  fromDate: string = todayKolkataIso(),
  toDate: string = addDaysIso(todayKolkataIso(), 1),
  actorUserId?: number | null,
): Promise<number> {
  const approvedLeaves = await db
    .select({
      leaveId: staffLeave.leaveId,
      staffId: staffLeave.staffId,
      fromDate: staffLeave.fromDate,
      toDate: staffLeave.toDate,
    })
    .from(staffLeave)
    .where(
      and(
        eq(staffLeave.status, "approved"),
        lte(staffLeave.fromDate, toDate),
        gte(staffLeave.toDate, fromDate),
      ),
    );

  let total = 0;
  for (const lv of approvedLeaves) {
    const res = await syncOpenSubstitutionsForStaffLeave({
      staffId: lv.staffId,
      fromDate,
      toDate,
      leaveId: lv.leaveId,
      actorUserId,
    });
    total += res.createdOrUpdated;
  }
  return total;
}

export async function getCurriculumCoursesDueForBatch(params: {
  batchId: number;
  ayId: number;
  yearNo?: number;
  semesterNo?: number | null;
}) {
  const [batchRows, existingOfferings] = await Promise.all([
    db
      .select({
        batchId: batch.batchId,
        programmeId: batch.programmeId,
        batchName: batch.name,
        programmeName: programme.name,
      })
      .from(batch)
      .innerJoin(programme, eq(batch.programmeId, programme.programmeId))
      .where(eq(batch.batchId, params.batchId))
      .limit(1),
    db
      .select({
        ccId: courseOffering.ccId,
        offeringId: courseOffering.offeringId,
        isActive: courseOffering.isActive,
      })
      .from(courseOffering)
      .where(
        and(
          eq(courseOffering.batchId, params.batchId),
          eq(courseOffering.ayId, params.ayId),
        ),
      ),
  ]);

  if (batchRows.length === 0) return { batchInfo: null, courses: [] };
  const b = batchRows[0];

  const conds = [
    eq(curriculumCourse.programmeId, b.programmeId),
    eq(curriculumCourse.isActive, 1),
    eq(course.isActive, 1),
  ];
  if (params.yearNo) conds.push(eq(curriculumCourse.yearNo, params.yearNo));
  if (params.semesterNo) conds.push(eq(curriculumCourse.semesterNo, params.semesterNo));

  const ccRows = await db
    .select({
      ccId: curriculumCourse.ccId,
      courseId: course.courseId,
      code: course.code,
      title: course.title,
      yearNo: curriculumCourse.yearNo,
      semesterNo: curriculumCourse.semesterNo,
      isElective: curriculumCourse.isElective,
      legacyCourseType: course.courseType,
    })
    .from(curriculumCourse)
    .innerJoin(course, eq(curriculumCourse.courseId, course.courseId))
    .where(and(...conds))
    .orderBy(
      asc(curriculumCourse.yearNo),
      asc(curriculumCourse.semesterNo),
      asc(curriculumCourse.sortOrder),
      asc(course.code),
    );

  const existingMap = new Map(existingOfferings.map((e) => [e.ccId, e]));
  return {
    batchInfo: b,
    courses: ccRows.map((c) => ({
      ...c,
      existingOfferingId: existingMap.get(c.ccId)?.offeringId ?? null,
      existingIsActive: existingMap.get(c.ccId)?.isActive === 1,
    })),
  };
}

export async function listActiveOfferingsWithFaculty(ayId?: number, batchId?: number) {
  const conds = [eq(courseOffering.isActive, 1)];
  if (ayId) conds.push(eq(courseOffering.ayId, ayId));
  if (batchId) conds.push(eq(courseOffering.batchId, batchId));

  const rows = await db
    .select({
      offeringId: courseOffering.offeringId,
      ccId: courseOffering.ccId,
      batchId: courseOffering.batchId,
      batchName: batch.name,
      programmeId: programme.programmeId,
      programmeName: programme.name,
      ayId: courseOffering.ayId,
      ayLabel: academicYear.label,
      coordinatorStaffId: courseOffering.coordinatorStaffId,
      coordinatorName: staff.name,
      courseId: course.courseId,
      courseCode: course.code,
      courseTitle: course.title,
      yearNo: curriculumCourse.yearNo,
      semesterNo: curriculumCourse.semesterNo,
    })
    .from(courseOffering)
    .innerJoin(curriculumCourse, eq(courseOffering.ccId, curriculumCourse.ccId))
    .innerJoin(course, eq(curriculumCourse.courseId, course.courseId))
    .innerJoin(batch, eq(courseOffering.batchId, batch.batchId))
    .innerJoin(programme, eq(batch.programmeId, programme.programmeId))
    .innerJoin(academicYear, eq(courseOffering.ayId, academicYear.ayId))
    .leftJoin(staff, eq(courseOffering.coordinatorStaffId, staff.staffId))
    .where(and(...conds))
    .orderBy(
      desc(academicYear.isCurrent),
      asc(programme.name),
      asc(batch.name),
      asc(curriculumCourse.yearNo),
      asc(course.code),
    );

  if (rows.length === 0) return [];

  const offIds = rows.map((r) => r.offeringId);
  const facRows = await db
    .select({
      offeringId: offeringFaculty.offeringId,
      staffId: offeringFaculty.staffId,
      staffName: staff.name,
      role: offeringFaculty.role,
      roleId: offeringFaculty.roleId,
      roleLabel: masterValue.label,
    })
    .from(offeringFaculty)
    .innerJoin(staff, eq(offeringFaculty.staffId, staff.staffId))
    .leftJoin(masterValue, eq(offeringFaculty.roleId, masterValue.valueId))
    .where(
      and(
        inArray(offeringFaculty.offeringId, offIds),
        eq(offeringFaculty.isActive, 1),
      ),
    )
    .orderBy(asc(staff.name));

  const facByOffering = new Map<number, typeof facRows>();
  for (const f of facRows) {
    const arr = facByOffering.get(f.offeringId) ?? [];
    arr.push(f);
    facByOffering.set(f.offeringId, arr);
  }

  return rows.map((r) => ({
    ...r,
    faculty: facByOffering.get(r.offeringId) ?? [],
  }));
}
