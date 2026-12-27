/**
 * What stops classes besides the calendar: hospital duty of a whole batch or section (the college
 * can say in Settings that classes go on then) and exam papers at the time of a class. Also which
 * teachers are at the hospital with students, or on exam duty.
 */
import { and, eq, gte, inArray, isNotNull, lte, ne, notInArray, sql } from "drizzle-orm";

import { db, type Tx } from "@/db";
import {
  academicYear,
  batch,
  clinicalArea,
  clinicalPosting,
  clinicalRotation,
  course,
  courseOffering,
  curriculumCourse,
  enrollment,
  exam,
  examSchedule,
  hospital,
  invigilationDuty,
  section,
  student,
} from "@/db/schema";
import { STUDIED } from "@/lib/batch-states";
import { EXAM_NOT_ON } from "@/lib/exam-rules";
import { OCCUPYING_POSTING_STATUSES } from "@/lib/clinical-training-rules";
import { dutyDays, NO_DUTY_DAYS, paperTime, type ClassStops, type DutyDays, type PaperTime } from "@/lib/duty-days-rules";
import { getMaster } from "@/lib/masters";
import { getSetting } from "@/lib/settings";

type Exec = typeof db | Tx;

type Span = { from: string; to: string; batchIds?: readonly number[] };

/** The college has classes on hospital duty days too (setting). */
export const classesGoOnThen = async () => (await getSetting<unknown>("academics.classes_on_duty_days", false)) === true;

async function loadDutyDays(
  p: Span,
  exec: Exec,
): Promise<DutyDays> {
  if (p.batchIds?.length === 0) return NO_DUTY_DAYS;
  // A student's own dates count before those of the rotation.
  const from = sql<string>`coalesce(${clinicalPosting.startDate}, ${clinicalRotation.startDate})`;
  const to = sql<string>`coalesce(${clinicalPosting.endDate}, ${clinicalRotation.endDate})`;
  const [classesGoOn, postings] = await Promise.all([
    classesGoOnThen(),
    exec
      .select({
        enrollmentId: clinicalPosting.enrollmentId,
        batchId: enrollment.batchId,
        ownStart: clinicalPosting.startDate,
        ownEnd: clinicalPosting.endDate,
        startDate: clinicalRotation.startDate,
        endDate: clinicalRotation.endDate,
      })
      .from(clinicalPosting)
      .innerJoin(clinicalRotation, eq(clinicalPosting.rotationId, clinicalRotation.rotationId))
      .innerJoin(enrollment, eq(clinicalPosting.enrollmentId, enrollment.enrollmentId))
      .where(
        and(
          eq(clinicalRotation.status, "active"),
          // Once signed off, its days were hospital duty all the same.
          inArray(clinicalPosting.status, [...OCCUPYING_POSTING_STATUSES]),
          lte(from, p.to),
          gte(to, p.from),
          p.batchIds ? inArray(enrollment.batchId, [...p.batchIds]) : undefined,
        ),
      ),
  ]);
  if (classesGoOn || postings.length === 0) return NO_DUTY_DAYS;
  const students = await exec
    .select({
      enrollmentId: enrollment.enrollmentId,
      batchId: enrollment.batchId,
      sectionId: enrollment.sectionId,
      joinedOn: student.admissionDate,
      ayStart: academicYear.startDate,
      ayEnd: academicYear.endDate,
    })
    .from(enrollment)
    .innerJoin(student, eq(enrollment.studentId, student.studentId))
    .innerJoin(academicYear, eq(enrollment.ayId, academicYear.ayId))
    .where(
      and(
        inArray(enrollment.batchId, [...new Set(postings.map((x) => x.batchId))]),
        inArray(enrollment.status, [...STUDIED]),
      ),
    );
  return dutyDays(
    students.map((x) => ({
      enrollmentId: x.enrollmentId,
      batchId: x.batchId,
      sectionId: x.sectionId,
      from: x.joinedOn && (!x.ayStart || x.joinedOn > x.ayStart) ? x.joinedOn : x.ayStart,
      to: x.ayEnd,
    })),
    postings.map((x) => ({ enrollmentId: x.enrollmentId, from: x.ownStart ?? x.startDate, to: x.ownEnd ?? x.endDate })),
  );
}

export type Paper = PaperTime & { scheduleId: number; subject: string };

/** Papers with a start time. Supplementary ones are for a few students only, so the batch goes on with its classes. */
export async function loadPapers(p: Span, exec: Exec = db): Promise<Paper[]> {
  const rows = await exec
    .select({
      scheduleId: examSchedule.scheduleId,
      batchId: exam.batchId,
      title: exam.name,
      subject: course.title,
      date: examSchedule.examDate,
      startTime: examSchedule.startTime,
      minutes: examSchedule.durationMin,
    })
    .from(examSchedule)
    .innerJoin(exam, eq(examSchedule.examId, exam.examId))
    .innerJoin(courseOffering, eq(examSchedule.offeringId, courseOffering.offeringId))
    .innerJoin(curriculumCourse, eq(courseOffering.ccId, curriculumCourse.ccId))
    .innerJoin(course, eq(curriculumCourse.courseId, course.courseId))
    .where(
      and(
        eq(examSchedule.isActive, 1),
        notInArray(exam.status, [...EXAM_NOT_ON]),
        ne(exam.kind, "supplementary"),
        gte(examSchedule.examDate, p.from),
        lte(examSchedule.examDate, p.to),
        p.batchIds ? inArray(exam.batchId, [...p.batchIds]) : undefined,
      ),
    );
  return rows.flatMap((x) => {
    const at = paperTime(x);
    return at ? [{ ...at, scheduleId: x.scheduleId, batchId: x.batchId, title: x.title, subject: x.subject }] : [];
  });
}

/** Hospital duty and papers between two dates; ask `whyStopped` about a class. */
export async function loadClassStops(p: Span, exec: Exec = db): Promise<ClassStops> {
  if (p.batchIds?.length === 0) return { duty: NO_DUTY_DAYS, papers: [] };
  const [duty, papers] = await Promise.all([loadDutyDays(p, exec), loadPapers(p, exec)]);
  return { duty, papers };
}

/** Teachers at the hospital with students. None when the college has classes on those days too. */
export async function loadHospitalTeachers(
  from: string,
  to: string,
): Promise<Array<{ staffId: number; from: string; to: string }>> {
  const staffId = sql<number>`coalesce(${clinicalPosting.supervisorStaffId}, ${clinicalRotation.supervisorStaffId})`;
  const start = sql<string>`coalesce(${clinicalPosting.startDate}, ${clinicalRotation.startDate})`;
  const end = sql<string>`coalesce(${clinicalPosting.endDate}, ${clinicalRotation.endDate})`;
  const [classesGoOn, rows] = await Promise.all([
    classesGoOnThen(),
    db
      .selectDistinct({ staffId, from: start, to: end })
      .from(clinicalPosting)
      .innerJoin(clinicalRotation, eq(clinicalPosting.rotationId, clinicalRotation.rotationId))
      .where(
        and(
          eq(clinicalRotation.status, "active"),
          inArray(clinicalPosting.status, [...OCCUPYING_POSTING_STATUSES]),
          isNotNull(staffId),
          lte(start, to),
          gte(end, from),
        ),
      ),
  ]);
  return classesGoOn ? [] : rows.map((x) => ({ ...x, staffId: Number(x.staffId) }));
}

/** Who is on exam duty between two dates; a paper without a start time or length: see `minutes` and `startTime`. */
export function loadExamDuties(from: string, to: string, exec: Pick<typeof db, "select"> = db, staffId?: number) {
  return exec
    .select({
      staffId: invigilationDuty.staffId,
      scheduleId: examSchedule.scheduleId,
      title: exam.name,
      subject: course.title,
      batchName: batch.name,
      date: examSchedule.examDate,
      startTime: examSchedule.startTime,
      minutes: examSchedule.durationMin,
    })
    .from(invigilationDuty)
    .innerJoin(examSchedule, eq(invigilationDuty.scheduleId, examSchedule.scheduleId))
    .innerJoin(exam, eq(examSchedule.examId, exam.examId))
    .innerJoin(batch, eq(exam.batchId, batch.batchId))
    .innerJoin(courseOffering, eq(examSchedule.offeringId, courseOffering.offeringId))
    .innerJoin(curriculumCourse, eq(courseOffering.ccId, curriculumCourse.ccId))
    .innerJoin(course, eq(curriculumCourse.courseId, course.courseId))
    .where(
      and(
        eq(invigilationDuty.isActive, 1),
        staffId ? eq(invigilationDuty.staffId, staffId) : undefined,
        eq(examSchedule.isActive, 1),
        notInArray(exam.status, [...EXAM_NOT_ON]),
        gte(examSchedule.examDate, from),
        lte(examSchedule.examDate, to),
      ),
    );
}

/** Hospital duty of one student, or of the teacher in charge there, with the place. Each stay once. */
export async function listHospitalStays(p: { from: string; to: string } & ({ enrollmentId: number } | { staffId: number })) {
  const start = sql<string>`coalesce(${clinicalPosting.startDate}, ${clinicalRotation.startDate})`;
  const end = sql<string>`coalesce(${clinicalPosting.endDate}, ${clinicalRotation.endDate})`;
  const inCharge = sql<number>`coalesce(${clinicalPosting.supervisorStaffId}, ${clinicalRotation.supervisorStaffId})`;
  const [rows, shifts] = await Promise.all([
    db
      .selectDistinct({
        rotationId: clinicalRotation.rotationId,
        area: clinicalArea.name,
        hospital: hospital.name,
        batchName: batch.name,
        sectionName: section.name,
        shiftCode: sql<string | null>`coalesce(${clinicalPosting.shift}, ${clinicalRotation.shiftCode})`,
        from: start,
        to: end,
      })
      .from(clinicalPosting)
      .innerJoin(clinicalRotation, eq(clinicalPosting.rotationId, clinicalRotation.rotationId))
      .innerJoin(clinicalArea, eq(clinicalPosting.areaId, clinicalArea.areaId))
      .innerJoin(hospital, eq(clinicalArea.hospitalId, hospital.hospitalId))
      .innerJoin(batch, eq(clinicalRotation.batchId, batch.batchId))
      .leftJoin(section, eq(clinicalRotation.sectionId, section.sectionId))
      .where(
        and(
          eq(clinicalRotation.status, "active"),
          inArray(clinicalPosting.status, [...OCCUPYING_POSTING_STATUSES]),
          "staffId" in p ? eq(inCharge, p.staffId) : eq(clinicalPosting.enrollmentId, p.enrollmentId),
          lte(start, p.to),
          gte(end, p.from),
        ),
      )
      .orderBy(start),
    getMaster("clinical_shift", { includeInactive: true }),
  ]);
  return rows.map(({ shiftCode, ...x }) => ({
    ...x,
    shift: shiftCode ? (shifts.find((s) => s.code === shiftCode)?.label ?? shiftCode) : null,
  }));
}
