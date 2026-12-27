/** The subjects each batch studies in an academic year, who teaches them and their classes. */
import { and, asc, count, desc, eq, inArray, notInArray } from "drizzle-orm";

import { db, withTransaction, type Tx } from "@/db";
import {
  academicYear,
  attendanceSession,
  batch,
  course,
  courseOffering,
  curriculumCourse,
  curriculumHours,
  designation,
  exam,
  examSchedule,
  masterValue,
  offeringFaculty,
  programme,
  staff,
  timetableSlot,
} from "@/db/schema";
import { lockTimetable, TEACHING_STAFF_TYPES } from "@/lib/academics";
import { recordAudit } from "@/lib/audit";
import { batchYearOfStudy } from "@/lib/department-scope-rules";
import { partForHours, partsToTeach, rolesOf, teachersKey, type AssignSubject } from "@/lib/subject-rules";
import { isExtraClass } from "@/lib/timetable-grid-rules";
import { effectiveValidity, isDateWithinValidity } from "@/lib/timetable-rules";

type Exec = typeof db | Tx;
type YearSpan = { ayId: number; startDate: string | null; endDate: string | null };

export type SubjectBatch = {
  batchId: number;
  name: string;
  programmeId: number;
  deptId: number | null;
  /** Year of study during the academic year; null when the batch isn't studying then. */
  yearNo: number | null;
  isActive: boolean;
};

/** Batches studying in the year, and any others that have subjects in it. */
export async function listSubjectBatches(ay: YearSpan): Promise<SubjectBatch[]> {
  const [rows, used] = await Promise.all([
    db
      .select({
        batchId: batch.batchId,
        name: batch.name,
        programmeId: batch.programmeId,
        deptId: programme.deptId,
        startYear: batch.startYear,
        durationYears: programme.durationYears,
        isActive: batch.isActive,
      })
      .from(batch)
      .innerJoin(programme, eq(batch.programmeId, programme.programmeId))
      .orderBy(asc(programme.name), desc(batch.startYear), asc(batch.name)),
    db.selectDistinct({ id: courseOffering.batchId }).from(courseOffering).where(eq(courseOffering.ayId, ay.ayId)),
  ]);
  const usedIds = new Set(used.map((x) => x.id));
  return rows
    .map((b) => ({
      batchId: b.batchId,
      name: b.name,
      programmeId: b.programmeId,
      deptId: b.deptId,
      isActive: b.isActive === 1,
      yearNo: ay.startDate ? batchYearOfStudy(b.startYear, ay.startDate, b.durationYears) : null,
    }))
    .filter((b) => (b.isActive && b.yearNo !== null) || usedIds.has(b.batchId));
}

export type CurriculumSubject = { ccId: number; programmeId: number; yearNo: number; code: string; title: string };

/** Subjects of the curriculum in use, by programme and year of study. */
export function listCurriculumSubjects(programmeIds: readonly number[], exec: Exec = db): Promise<CurriculumSubject[]> {
  if (programmeIds.length === 0) return Promise.resolve([]);
  return exec
    .select({
      ccId: curriculumCourse.ccId,
      programmeId: curriculumCourse.programmeId,
      yearNo: curriculumCourse.yearNo,
      code: course.code,
      title: course.title,
    })
    .from(curriculumCourse)
    .innerJoin(course, eq(curriculumCourse.courseId, course.courseId))
    .where(
      and(
        inArray(curriculumCourse.programmeId, [...new Set(programmeIds)]),
        eq(curriculumCourse.isActive, 1),
        eq(course.isActive, 1),
      ),
    )
    .orderBy(asc(curriculumCourse.yearNo), asc(curriculumCourse.sortOrder), asc(course.code));
}

/**
 * Gives every batch studying in the year the subjects the Curriculum has for
 * its year of study. Only adds what was never there, so a subject switched off
 * stays off. A finished year is left as it was. Returns how many were added.
 */
export async function syncSubjects(ay: YearSpan, userId: number, today: string): Promise<number> {
  if (!ay.startDate || (ay.endDate && ay.endDate < today)) return 0;
  const batches = (await listSubjectBatches(ay)).filter((b) => b.isActive && b.yearNo !== null);
  const curriculum = await listCurriculumSubjects(batches.map((b) => b.programmeId));
  const missingFrom = async (exec: Exec) => {
    const there = new Set(
      (
        await exec
          .select({ ccId: courseOffering.ccId, batchId: courseOffering.batchId })
          .from(courseOffering)
          .where(eq(courseOffering.ayId, ay.ayId))
      ).map((x) => `${x.batchId}:${x.ccId}`),
    );
    return batches
      .map((b) => ({
        batchId: b.batchId,
        yearNo: b.yearNo,
        ccIds: curriculum
          .filter((x) => x.programmeId === b.programmeId && x.yearNo === b.yearNo && !there.has(`${b.batchId}:${x.ccId}`))
          .map((x) => x.ccId),
      }))
      .filter((x) => x.ccIds.length > 0);
  };
  // Nearly always nothing to do: look first, lock only to add.
  if ((await missingFrom(db)).length === 0) return 0;
  return withTransaction(async (tx) => {
    await lockTimetable(tx);
    const missing = await missingFrom(tx);
    for (const x of missing) {
      await tx
        .insert(courseOffering)
        .values(x.ccIds.map((ccId) => ({ ccId, batchId: x.batchId, ayId: ay.ayId, isActive: 1, createdBy: userId })));
      await recordAudit(
        {
          userId,
          action: "course_offering.from_curriculum",
          entityName: "course_offering",
          entityId: `${x.batchId}:${ay.ayId}`,
          newValue: { ...x, ayId: ay.ayId },
        },
        tx,
      );
    }
    return missing.reduce((n, x) => n + x.ccIds.length, 0);
  });
}

/** Hours the Curriculum asks for, by placement and part of the subject. */
export async function listHours(ccIds: readonly number[]): Promise<Map<number, Map<string, number>>> {
  const out = new Map<number, Map<string, number>>();
  if (ccIds.length === 0) return out;
  const rows = await db
    .select({ ccId: curriculumHours.ccId, code: masterValue.code, hours: curriculumHours.recommendedHours })
    .from(curriculumHours)
    .innerJoin(masterValue, eq(curriculumHours.componentId, masterValue.valueId))
    .where(inArray(curriculumHours.ccId, [...new Set(ccIds)]));
  for (const x of rows) {
    if (x.hours <= 0) continue;
    const parts = out.get(x.ccId) ?? new Map<string, number>();
    const part = partForHours(x.code);
    parts.set(part, (parts.get(part) ?? 0) + x.hours);
    out.set(x.ccId, parts);
  }
  return out;
}

export type TeacherChoice = {
  staffId: number;
  name: string;
  code: string | null;
  designation: string | null;
  /** Subjects taught in the year, by batch. */
  subjects: Array<{ offeringId: number; batchId: number }>;
  /** Classes in a normal week. */
  classes: number;
};

/** Everyone who can teach, with what they already do in the year. */
export async function listTeacherChoices(ayId: number, today: string): Promise<TeacherChoice[]> {
  const [people, offerings] = await Promise.all([
    db
      .select({ staffId: staff.staffId, name: staff.name, code: staff.employeeCode, designation: designation.title })
      .from(staff)
      .leftJoin(designation, eq(staff.designationId, designation.designationId))
      .where(and(eq(staff.status, "active"), inArray(staff.staffType, [...TEACHING_STAFF_TYPES])))
      .orderBy(asc(staff.name)),
    db
      .select({ offeringId: courseOffering.offeringId, batchId: courseOffering.batchId })
      .from(courseOffering)
      .where(and(eq(courseOffering.ayId, ayId), eq(courseOffering.isActive, 1))),
  ]);
  const ids = offerings.map((x) => x.offeringId);
  const [teachers, classes] = await Promise.all([listTeachers(ids), listClassesToCome(ids, today)]);
  const weekly = new Map<number, number>();
  for (const list of classes.values()) {
    for (const x of list) if (x.weekly && x.staffId) weekly.set(x.staffId, (weekly.get(x.staffId) ?? 0) + 1);
  }
  return people.map((p) => ({
    ...p,
    subjects: offerings.filter((o) => teachers.get(o.offeringId)?.some((t) => t.staffId === p.staffId)),
    classes: weekly.get(p.staffId) ?? 0,
  }));
}

export type SubjectClass = {
  slotId: number;
  staffId: number | null;
  weekly: boolean;
};

/** Classes on the timetable that are held on or after `today`; `weekly` ones run in a normal week now. */
export async function listClassesToCome(
  offeringIds: readonly number[],
  today: string,
  exec: Exec = db,
): Promise<Map<number, SubjectClass[]>> {
  const out = new Map<number, SubjectClass[]>();
  if (offeringIds.length === 0) return out;
  const rows = await exec
    .select({
      slotId: timetableSlot.slotId,
      offeringId: timetableSlot.offeringId,
      staffId: timetableSlot.staffId,
      slotType: timetableSlot.slotType,
      typeCode: masterValue.code,
      validFrom: timetableSlot.validFrom,
      validTo: timetableSlot.validTo,
      ayStart: academicYear.startDate,
      ayEnd: academicYear.endDate,
    })
    .from(timetableSlot)
    .innerJoin(courseOffering, eq(timetableSlot.offeringId, courseOffering.offeringId))
    .innerJoin(academicYear, eq(courseOffering.ayId, academicYear.ayId))
    .leftJoin(masterValue, eq(timetableSlot.slotTypeId, masterValue.valueId))
    .where(and(inArray(timetableSlot.offeringId, [...offeringIds]), eq(timetableSlot.isActive, 1)));
  for (const x of rows) {
    const v = effectiveValidity(x.validFrom, x.validTo, x.ayStart, x.ayEnd);
    if (v.validTo && v.validTo < today) continue;
    // Before the year begins a normal week is that of its first day.
    const day = x.ayStart && today < x.ayStart ? x.ayStart : today;
    const kind = x.typeCode ?? x.slotType;
    const list = out.get(x.offeringId) ?? [];
    list.push({
      slotId: x.slotId,
      staffId: x.staffId,
      weekly: kind !== "free" && !isExtraClass(x) && isDateWithinValidity(day, v.validFrom, v.validTo),
    });
    out.set(x.offeringId, list);
  }
  return out;
}

/** Everyone listed as teaching these subjects, by subject. */
export async function listTeachers(offeringIds: readonly number[], exec: Exec = db) {
  const rows =
    offeringIds.length === 0
      ? []
      : await exec
          .select({
            offeringId: offeringFaculty.offeringId,
            staffId: offeringFaculty.staffId,
            name: staff.name,
            userId: staff.userId,
            status: staff.status,
            role: offeringFaculty.role,
            designation: designation.title,
          })
          .from(offeringFaculty)
          .innerJoin(staff, eq(offeringFaculty.staffId, staff.staffId))
          .leftJoin(designation, eq(staff.designationId, designation.designationId))
          .where(and(inArray(offeringFaculty.offeringId, [...offeringIds]), eq(offeringFaculty.isActive, 1)))
          .orderBy(asc(staff.name));
  const out = new Map<number, typeof rows>();
  for (const x of rows) out.set(x.offeringId, [...(out.get(x.offeringId) ?? []), x]);
  return out;
}

/** Who teaches the clinical part of each of a batch's subjects, by placement in the Curriculum. */
export async function listClinicalTeachers(batchId: number): Promise<Record<number, number[]>> {
  const rows = await db
    .select({ ccId: courseOffering.ccId, staffId: offeringFaculty.staffId, role: offeringFaculty.role })
    .from(offeringFaculty)
    .innerJoin(courseOffering, eq(offeringFaculty.offeringId, courseOffering.offeringId))
    .where(and(eq(courseOffering.batchId, batchId), eq(courseOffering.isActive, 1), eq(offeringFaculty.isActive, 1)));
  const out: Record<number, number[]> = {};
  for (const x of rows) if (rolesOf(x.role).includes("clinical")) (out[x.ccId] ??= []).push(x.staffId);
  return out;
}

/** Exams still running or to come that have a paper of this subject. */
export async function listOpenPapers(offeringIds: readonly number[], exec: Exec = db) {
  if (offeringIds.length === 0) return [];
  return exec
    .selectDistinct({ offeringId: examSchedule.offeringId, exam: exam.name })
    .from(examSchedule)
    .innerJoin(exam, eq(examSchedule.examId, exam.examId))
    .where(
      and(
        inArray(examSchedule.offeringId, [...offeringIds]),
        eq(examSchedule.isActive, 1),
        notInArray(exam.status, ["published", "cancelled"]),
      ),
    );
}

/** The subjects of some batches in a year, removed ones included. */
export async function listSubjects(p: { ayId: number; batchIds: readonly number[]; today: string }) {
  if (p.batchIds.length === 0) return [];
  const rows = await db
    .select({
      offeringId: courseOffering.offeringId,
      batchId: courseOffering.batchId,
      ccId: courseOffering.ccId,
      courseId: curriculumCourse.courseId,
      isActive: courseOffering.isActive,
      yearNo: curriculumCourse.yearNo,
      placed: curriculumCourse.isActive,
      courseOn: course.isActive,
      code: course.code,
      title: course.title,
    })
    .from(courseOffering)
    .innerJoin(curriculumCourse, eq(courseOffering.ccId, curriculumCourse.ccId))
    .innerJoin(course, eq(curriculumCourse.courseId, course.courseId))
    .where(and(eq(courseOffering.ayId, p.ayId), inArray(courseOffering.batchId, [...p.batchIds])))
    .orderBy(asc(curriculumCourse.yearNo), asc(curriculumCourse.sortOrder), asc(course.code));
  const ids = rows.map((x) => x.offeringId);
  const [hours, teachers, classes, papers, held] = await Promise.all([
    listHours(rows.map((x) => x.ccId)),
    listTeachers(ids),
    listClassesToCome(ids, p.today),
    listOpenPapers(ids),
    ids.length === 0
      ? Promise.resolve([])
      : db
          .select({ id: attendanceSession.offeringId, n: count() })
          .from(attendanceSession)
          .where(and(inArray(attendanceSession.offeringId, ids), eq(attendanceSession.isActive, 1)))
          .groupBy(attendanceSession.offeringId),
  ]);
  const heldN = new Map(held.map((x) => [x.id, Number(x.n)]));
  return rows.map(({ placed, courseOn, ...x }) => ({
    ...x,
    /** False once it is taken out of the Curriculum. */
    inCurriculum: placed === 1 && courseOn === 1,
    hours: hours.get(x.ccId) ?? new Map<string, number>(),
    isActive: x.isActive === 1,
    teachers: teachers.get(x.offeringId) ?? [],
    classes: classes.get(x.offeringId) ?? [],
    openExams: papers.filter((e) => e.offeringId === x.offeringId).map((e) => e.exam),
    /** Classes with attendance taken. */
    held: heldN.get(x.offeringId) ?? 0,
  }));
}

export type Subject = Awaited<ReturnType<typeof listSubjects>>[number];

/** A subject as the teacher panel needs it. */
export function toAssign(x: Subject, activeCodes: readonly string[]): AssignSubject {
  const taught = x.teachers.flatMap((t) => rolesOf(t.role));
  return {
    offeringId: x.offeringId,
    title: x.title,
    code: x.code,
    parts: partsToTeach(x.hours, taught, activeCodes).map((code) => ({ code, hours: x.hours.get(code) ?? 0 })),
    teachers: x.teachers.map((t) => ({
      staffId: t.staffId,
      name: t.name,
      left: t.status !== "active",
      roles: rolesOf(t.role),
      classes: x.classes.filter((k) => k.staffId === t.staffId).length,
    })),
    alone: x.classes.filter((k) => k.staffId === null).length,
    was: teachersKey(x.teachers),
  };
}

/** The academic year and batch of a subject, to open its page. */
export async function findSubjectPlace(offeringId: number): Promise<{ ayId: number; batchId: number } | null> {
  if (!Number.isInteger(offeringId) || offeringId <= 0) return null;
  const [row] = await db
    .select({ ayId: courseOffering.ayId, batchId: courseOffering.batchId })
    .from(courseOffering)
    .where(eq(courseOffering.offeringId, offeringId))
    .limit(1);
  return row ?? null;
}
