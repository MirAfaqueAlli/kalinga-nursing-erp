/**
 * The mandatory final-year internship (INC "Integrated Practice" for B.Sc,
 * "Integrated Supervised Internship" for GNM). One record per final-year
 * enrollment: the internship course, period, required hours and mentor. Duty
 * hours are not entered here: they come from C16 duty attendance on rotations
 * for the internship course (`getClinicalHoursForEnrollments`). Completing the
 * internship needs those hours and issues a certificate number.
 *
 * This module owns `internship`. Nothing is deleted: records are completed or
 * discontinued.
 */

import { and, asc, desc, eq, inArray, isNotNull, ne, or, sql } from "drizzle-orm";

import { db, withTransaction, type Tx } from "@/db";
import {
  batch,
  clinicalArea,
  clinicalPosting,
  clinicalRotation,
  course,
  curriculumCourse,
  curriculumHours,
  enrollment,
  hospital,
  institution,
  internship,
  masterValue,
  masterType,
  programme,
  staff,
  student,
} from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import { getClinicalHoursForEnrollments } from "@/lib/clinical";
import { isDuplicate } from "@/lib/db-errors";
import { formatSerial } from "@/lib/exam-rules";
import {
  completeError,
  discontinueError,
  extendError,
  groupInternships,
  hoursProgress,
  internshipDetailsError,
  internshipPhase,
  internshipYearError,
  type InternshipPhase,
} from "@/lib/internship-rules";
import { todayKolkataIso } from "@/lib/leave-rules";
import { likePattern } from "@/lib/library-rules";
import { getMaster } from "@/lib/masters";
import { utcNowSql } from "@/lib/notice-rules";
import { rollNoShown } from "@/lib/roll-no";
import { getSetting } from "@/lib/settings";

/** A rule broken by an internship write; the message is safe to show. */
export class InternshipError extends Error {}

export async function getInternshipCertificatePattern(): Promise<string> {
  return String((await getSetting<string>("numbering.internship_certificate_pattern", "INT-{YEAR}-{SEQ4}")) || "INT-{YEAR}-{SEQ4}");
}

export async function getPerformanceOptions() {
  return getMaster("internship_performance");
}

export type InternshipCourse = {
  ccId: number;
  code: string;
  title: string;
  programmeId: number;
  programmeName: string;
  /** The programme's department. */
  deptId: number;
  yearNo: number;
  hours: number;
  /** Every subject it is made of: one, or one for each clinical area. */
  ccIds: number[];
};

/** The internships of the curriculum: what an internship record can be for. */
export async function listInternshipCourses(): Promise<InternshipCourse[]> {
  const rows = await db
    .select({
      ccId: curriculumCourse.ccId,
      code: course.code,
      title: course.title,
      programmeId: curriculumCourse.programmeId,
      programmeName: programme.name,
      deptId: programme.deptId,
      yearNo: curriculumCourse.yearNo,
      hours: curriculumHours.recommendedHours,
    })
    .from(curriculumHours)
    .innerJoin(masterValue, eq(masterValue.valueId, curriculumHours.componentId))
    .innerJoin(masterType, eq(masterType.masterTypeId, masterValue.masterTypeId))
    .innerJoin(curriculumCourse, eq(curriculumCourse.ccId, curriculumHours.ccId))
    .innerJoin(course, eq(course.courseId, curriculumCourse.courseId))
    .innerJoin(programme, eq(programme.programmeId, curriculumCourse.programmeId))
    .where(
      and(
        eq(masterValue.code, "internship"),
        eq(masterType.code, "hour_component"),
        eq(curriculumCourse.isActive, 1),
        sql`${curriculumHours.recommendedHours} > 0`,
      ),
    )
    .orderBy(asc(programme.name), asc(curriculumCourse.yearNo), asc(curriculumCourse.sortOrder), asc(course.code));
  return groupInternships(rows.map((r) => ({ ...r, hours: Number(r.hours) })));
}

/** The subjects whose hospital duty counts for a record of this subject. */
const partsOf = (courses: readonly InternshipCourse[], ccId: number): number[] => courses.find((c) => c.ccIds.includes(ccId))?.ccIds ?? [ccId];

export async function listMentorOptions() {
  return db
    .select({ staffId: staff.staffId, name: staff.name })
    .from(staff)
    .where(eq(staff.status, "active"))
    .orderBy(asc(staff.name));
}

export type Candidate = {
  enrollmentId: number;
  name: string;
  admissionNo: string | null;
  rollNo: string | null;
  batchName: string;
};

/** Active enrollments in the course's programme and year that have no internship record yet. */
export async function listCandidates(ccId: number): Promise<Candidate[]> {
  const cc = (await listInternshipCourses()).find((c) => c.ccId === ccId);
  if (!cc) return [];
  return db
    .select({
      enrollmentId: enrollment.enrollmentId,
      name: student.name,
      admissionNo: student.admissionNo,
      rollNo: rollNoShown,
      batchName: batch.name,
    })
    .from(enrollment)
    .innerJoin(student, eq(student.studentId, enrollment.studentId))
    .innerJoin(batch, eq(batch.batchId, enrollment.batchId))
    .leftJoin(internship, eq(internship.enrollmentId, enrollment.enrollmentId))
    .where(
      and(
        eq(enrollment.status, "active"),
        eq(batch.programmeId, cc.programmeId),
        eq(enrollment.yearNo, cc.yearNo),
        sql`${internship.internshipId} IS NULL`,
      ),
    )
    .orderBy(asc(batch.name), asc(student.name));
}

async function mentorExists(staffId: number | null) {
  if (staffId === null) return;
  const r = await db.select({ id: staff.staffId }).from(staff).where(and(eq(staff.staffId, staffId), eq(staff.status, "active"))).limit(1);
  if (!r[0]) throw new InternshipError("Choose an active staff member as mentor.");
}

export async function createInternships(input: {
  ccId: number;
  enrollmentIds: number[];
  startDate: string;
  endDate: string;
  hoursRequired: number | null;
  mentorStaffId: number | null;
  actorUserId: number;
}): Promise<{ created: number[]; skipped: string[] }> {
  const cc = (await listInternshipCourses()).find((c) => c.ccId === input.ccId);
  if (!cc) throw new InternshipError("Choose the internship course.");
  const ids = [...new Set(input.enrollmentIds)];
  if (ids.length === 0) throw new InternshipError("Choose at least one student.");
  if (ids.length > 300) throw new InternshipError("Add at most 300 students at a time.");
  const hoursRequired = input.hoursRequired ?? cc.hours;
  const problem = internshipDetailsError({ startDate: input.startDate, endDate: input.endDate, hoursRequired });
  if (problem) throw new InternshipError(problem);
  await mentorExists(input.mentorStaffId);

  const enrs = await db
    .select({
      enrollmentId: enrollment.enrollmentId,
      status: enrollment.status,
      yearNo: enrollment.yearNo,
      programmeId: batch.programmeId,
      name: student.name,
    })
    .from(enrollment)
    .innerJoin(batch, eq(batch.batchId, enrollment.batchId))
    .innerJoin(student, eq(student.studentId, enrollment.studentId))
    .where(inArray(enrollment.enrollmentId, ids));
  const byId = new Map(enrs.map((e) => [e.enrollmentId, e]));

  return withTransaction(async (tx) => {
    const created: number[] = [];
    const skipped: string[] = [];
    const now = utcNowSql();
    for (const id of ids) {
      const e = byId.get(id);
      if (!e) {
        skipped.push(`Enrollment ${id}: not found`);
        continue;
      }
      if (e.status !== "active") {
        skipped.push(`${e.name}: enrollment is ${e.status}`);
        continue;
      }
      const yearProblem = internshipYearError(cc, e);
      if (yearProblem) {
        skipped.push(`${e.name}: ${yearProblem}`);
        continue;
      }
      try {
        const ins = await tx.transaction((sp) =>
          sp.insert(internship).values({
            enrollmentId: id,
            ccId: cc.ccId,
            startDate: input.startDate,
            endDate: input.endDate,
            hoursRequired,
            mentorStaffId: input.mentorStaffId,
            status: "active",
            createdBy: input.actorUserId,
            updatedBy: input.actorUserId,
            createdAt: now,
            updatedAt: now,
          }),
        );
        const internshipId = Number(ins[0].insertId);
        created.push(internshipId);
        await recordAudit(
          {
            userId: input.actorUserId,
            action: "internship.record.create",
            entityName: "internship",
            entityId: internshipId,
            newValue: { enrollmentId: id, ccId: cc.ccId, startDate: input.startDate, endDate: input.endDate, hoursRequired, mentorStaffId: input.mentorStaffId },
          },
          tx,
        );
      } catch (err) {
        if (!isDuplicate(err)) throw err;
        skipped.push(`${e.name}: already has an internship record`);
      }
    }
    return { created, skipped };
  });
}

// ---- Reading -----------------------------------------------------------------------

export type InternshipRow = {
  internshipId: number;
  enrollmentId: number;
  ccId: number;
  courseCode: string;
  courseTitle: string;
  studentName: string;
  admissionNo: string | null;
  rollNo: string | null;
  batchName: string;
  ownerUserId: number | null;
  startDate: string;
  endDate: string;
  hoursRequired: number;
  hoursDone: number;
  percent: number;
  mentorStaffId: number | null;
  mentorName: string | null;
  status: string;
  phase: InternshipPhase;
  extensionCount: number;
  extensionReason: string | null;
  performanceCode: string | null;
  performanceLabel: string | null;
  remarks: string | null;
  completedOn: string | null;
  certificateNo: string | null;
  certificateIssuedOn: string | null;
  discontinuedReason: string | null;
};

const selectRow = {
  internshipId: internship.internshipId,
  enrollmentId: internship.enrollmentId,
  ccId: internship.ccId,
  courseCode: course.code,
  courseTitle: course.title,
  studentName: student.name,
  admissionNo: student.admissionNo,
  rollNo: rollNoShown,
  batchName: batch.name,
  ownerUserId: student.userId,
  startDate: internship.startDate,
  endDate: internship.endDate,
  hoursRequired: internship.hoursRequired,
  mentorStaffId: internship.mentorStaffId,
  mentorName: staff.name,
  status: internship.status,
  extensionCount: internship.extensionCount,
  extensionReason: internship.extensionReason,
  performanceCode: internship.performanceCode,
  remarks: internship.remarks,
  completedOn: internship.completedOn,
  certificateNo: internship.certificateNo,
  certificateIssuedOn: internship.certificateIssuedOn,
  discontinuedReason: internship.discontinuedReason,
};

function baseQuery() {
  return db
    .select(selectRow)
    .from(internship)
    .innerJoin(enrollment, eq(enrollment.enrollmentId, internship.enrollmentId))
    .innerJoin(student, eq(student.studentId, enrollment.studentId))
    .innerJoin(batch, eq(batch.batchId, enrollment.batchId))
    .innerJoin(curriculumCourse, eq(curriculumCourse.ccId, internship.ccId))
    .innerJoin(course, eq(course.courseId, curriculumCourse.courseId))
    .leftJoin(staff, eq(staff.staffId, internship.mentorStaffId));
}

type RawRow = Awaited<ReturnType<typeof baseQuery>>[number];

async function decorate(rows: RawRow[]): Promise<InternshipRow[]> {
  const [hours, perf, courses] = await Promise.all([
    getClinicalHoursForEnrollments(rows.map((r) => r.enrollmentId)),
    getMaster("internship_performance", { includeInactive: true }),
    listInternshipCourses(),
  ]);
  const today = todayKolkataIso();
  const perfLabel = new Map(perf.map((p) => [p.code, p.label]));
  return rows.map((r) => {
    const parts = partsOf(courses, r.ccId);
    const done = hours.filter((h) => h.enrollmentId === r.enrollmentId && parts.includes(h.ccId)).reduce((s, h) => s + h.hours, 0);
    const prog = hoursProgress(done, r.hoursRequired);
    const whole = parts.length > 1 ? courses.find((c) => c.ccIds === parts) : undefined;
    return {
      ...r,
      courseCode: whole?.code ?? r.courseCode,
      courseTitle: whole?.title ?? r.courseTitle,
      hoursDone: prog.done,
      percent: prog.percent,
      phase: internshipPhase(r, today),
      performanceLabel: r.performanceCode ? (perfLabel.get(r.performanceCode) ?? r.performanceCode) : null,
    };
  });
}

export const INTERNSHIP_FILTERS = ["active", "completed", "discontinued"] as const;

export async function listInternships(params: { status?: string | null; ccId?: number | null; q?: string | null }): Promise<InternshipRow[]> {
  const q = params.q?.trim() ?? "";
  const pat = q.length >= 2 ? likePattern(q) : null;
  const parts = params.ccId ? partsOf(await listInternshipCourses(), params.ccId) : null;
  const rows = await baseQuery()
    .where(
      and(
        params.status ? eq(internship.status, params.status) : undefined,
        parts ? inArray(internship.ccId, parts) : undefined,
        pat
          ? or(
              sql`${student.name} LIKE ${pat} ESCAPE '!'`,
              sql`${student.admissionNo} LIKE ${pat} ESCAPE '!'`,
              sql`${rollNoShown} LIKE ${pat} ESCAPE '!'`,
            )
          : undefined,
      ),
    )
    .orderBy(asc(internship.endDate), asc(student.name))
    .limit(500);
  return decorate(rows);
}

export async function getInternshipCounts(): Promise<Record<string, number>> {
  const rows = await db.select({ status: internship.status, n: sql<number>`COUNT(*)` }).from(internship).groupBy(internship.status);
  const out: Record<string, number> = { active: 0, completed: 0, discontinued: 0 };
  for (const r of rows) out[r.status] = Number(r.n);
  return out;
}

export type InternshipPosting = {
  postingId: number;
  hospitalName: string;
  areaName: string;
  startDate: string | null;
  endDate: string | null;
  status: string;
};

async function postingsFor(enrollmentId: number, ccId: number): Promise<InternshipPosting[]> {
  const parts = partsOf(await listInternshipCourses(), ccId);
  return db
    .select({
      postingId: clinicalPosting.postingId,
      hospitalName: hospital.name,
      areaName: clinicalArea.name,
      startDate: clinicalPosting.startDate,
      endDate: clinicalPosting.endDate,
      status: clinicalPosting.status,
    })
    .from(clinicalPosting)
    .innerJoin(clinicalRotation, eq(clinicalRotation.rotationId, clinicalPosting.rotationId))
    .innerJoin(clinicalArea, eq(clinicalArea.areaId, clinicalPosting.areaId))
    .innerJoin(hospital, eq(hospital.hospitalId, clinicalArea.hospitalId))
    .where(and(eq(clinicalPosting.enrollmentId, enrollmentId), inArray(clinicalRotation.ccId, parts), ne(clinicalPosting.status, "cancelled")))
    .orderBy(asc(clinicalPosting.startDate));
}

export async function getInternship(internshipId: number): Promise<(InternshipRow & { postings: InternshipPosting[] }) | null> {
  const rows = await baseQuery().where(eq(internship.internshipId, internshipId)).limit(1);
  if (!rows[0]) return null;
  const [row] = await decorate(rows);
  return { ...row, postings: await postingsFor(row.enrollmentId, row.ccId) };
}

/** The student's most recent internship record, if any. */
export async function getMyInternship(userId: number): Promise<(InternshipRow & { postings: InternshipPosting[] }) | null> {
  const rows = await baseQuery().where(eq(student.userId, userId)).orderBy(desc(internship.internshipId)).limit(1);
  if (!rows[0]) return null;
  const [row] = await decorate(rows);
  return { ...row, postings: await postingsFor(row.enrollmentId, row.ccId) };
}

// ---- Writing -----------------------------------------------------------------------

async function lockInternship(tx: Tx, internshipId: number) {
  const rows = await tx.select().from(internship).where(eq(internship.internshipId, internshipId)).for("update").limit(1);
  if (!rows[0]) throw new InternshipError("Internship record not found.");
  return rows[0];
}

export async function updateInternship(input: {
  internshipId: number;
  startDate: string;
  hoursRequired: number;
  mentorStaffId: number | null;
  remarks: string | null;
  actorUserId: number;
}): Promise<void> {
  await mentorExists(input.mentorStaffId);
  await withTransaction(async (tx) => {
    const cur = await lockInternship(tx, input.internshipId);
    if (cur.status !== "active") throw new InternshipError("Only an internship in progress can be changed.");
    const problem = internshipDetailsError({ startDate: input.startDate, endDate: cur.endDate, hoursRequired: input.hoursRequired });
    if (problem) throw new InternshipError(problem);
    const next = {
      startDate: input.startDate,
      hoursRequired: input.hoursRequired,
      mentorStaffId: input.mentorStaffId,
      remarks: input.remarks?.trim().slice(0, 500) || null,
    };
    await tx.update(internship).set({ ...next, updatedBy: input.actorUserId, updatedAt: utcNowSql() }).where(eq(internship.internshipId, cur.internshipId));
    await recordAudit(
      {
        userId: input.actorUserId,
        action: "internship.record.update",
        entityName: "internship",
        entityId: cur.internshipId,
        oldValue: { startDate: cur.startDate, hoursRequired: cur.hoursRequired, mentorStaffId: cur.mentorStaffId, remarks: cur.remarks },
        newValue: next,
      },
      tx,
    );
  });
}

export async function extendInternship(input: { internshipId: number; newEndDate: string; reason: string; actorUserId: number }): Promise<void> {
  await withTransaction(async (tx) => {
    const cur = await lockInternship(tx, input.internshipId);
    const problem = extendError({ status: cur.status, endDate: cur.endDate, newEndDate: input.newEndDate, reason: input.reason });
    if (problem) throw new InternshipError(problem);
    const details = internshipDetailsError({ startDate: cur.startDate, endDate: input.newEndDate, hoursRequired: cur.hoursRequired });
    if (details) throw new InternshipError(details);
    await tx
      .update(internship)
      .set({
        endDate: input.newEndDate,
        extensionCount: cur.extensionCount + 1,
        extensionReason: input.reason.trim(),
        updatedBy: input.actorUserId,
        updatedAt: utcNowSql(),
      })
      .where(eq(internship.internshipId, cur.internshipId));
    await recordAudit(
      {
        userId: input.actorUserId,
        action: "internship.record.extend",
        entityName: "internship",
        entityId: cur.internshipId,
        oldValue: { endDate: cur.endDate },
        newValue: { endDate: input.newEndDate, reason: input.reason.trim() },
      },
      tx,
    );
  });
}

async function nextCertificateNo(tx: Tx): Promise<string> {
  const pattern = await getInternshipCertificatePattern();
  const year = Number(todayKolkataIso().slice(0, 4));
  const existing = await tx.select({ c: internship.certificateNo }).from(internship).where(isNotNull(internship.certificateNo)).for("update");
  const used = new Set(existing.map((r) => String(r.c).toUpperCase()));
  let seq = existing.filter((r) => String(r.c).includes(String(year))).length + 1;
  let no = formatSerial(pattern, year, seq);
  while (used.has(no.toUpperCase())) no = formatSerial(pattern, year, ++seq);
  return no;
}

export async function completeInternship(input: {
  internshipId: number;
  performanceCode: string;
  remarks: string | null;
  actorUserId: number;
}): Promise<{ certificateNo: string }> {
  const perf = await getPerformanceOptions();
  const performance = perf.find((p) => p.code === input.performanceCode) ?? null;
  const courses = await listInternshipCourses();
  return withTransaction(async (tx) => {
    const cur = await lockInternship(tx, input.internshipId);
    const hours = await getClinicalHoursForEnrollments([cur.enrollmentId]);
    const parts = partsOf(courses, cur.ccId);
    const done = hours.filter((h) => parts.includes(h.ccId)).reduce((s, h) => s + h.hours, 0);
    const today = todayKolkataIso();
    const problem = completeError({
      status: cur.status,
      startDate: cur.startDate,
      hoursDone: done,
      hoursRequired: cur.hoursRequired,
      performanceCode: performance?.code ?? null,
      todayIso: today,
    });
    if (problem) throw new InternshipError(problem);
    const certificateNo = await nextCertificateNo(tx);
    await tx
      .update(internship)
      .set({
        status: "completed",
        performanceCode: performance!.code,
        remarks: input.remarks?.trim().slice(0, 500) || cur.remarks,
        completedOn: today,
        certificateNo,
        certificateIssuedOn: today,
        updatedBy: input.actorUserId,
        updatedAt: utcNowSql(),
      })
      .where(eq(internship.internshipId, cur.internshipId));
    await recordAudit(
      {
        userId: input.actorUserId,
        action: "internship.record.complete",
        entityName: "internship",
        entityId: cur.internshipId,
        oldValue: { status: cur.status },
        newValue: { status: "completed", hoursDone: done, performance: performance!.code, certificateNo },
      },
      tx,
    );
    return { certificateNo };
  });
}

export async function discontinueInternship(input: { internshipId: number; reason: string; actorUserId: number }): Promise<void> {
  await withTransaction(async (tx) => {
    const cur = await lockInternship(tx, input.internshipId);
    const problem = discontinueError({ status: cur.status, reason: input.reason });
    if (problem) throw new InternshipError(problem);
    await tx
      .update(internship)
      .set({ status: "discontinued", discontinuedReason: input.reason.trim(), updatedBy: input.actorUserId, updatedAt: utcNowSql() })
      .where(eq(internship.internshipId, cur.internshipId));
    await recordAudit(
      {
        userId: input.actorUserId,
        action: "internship.record.discontinue",
        entityName: "internship",
        entityId: cur.internshipId,
        oldValue: { status: cur.status },
        newValue: { status: "discontinued", reason: input.reason.trim() },
      },
      tx,
    );
  });
}

export async function getInstitutionName(): Promise<string> {
  const inst = await db.select({ name: institution.name }).from(institution).limit(1);
  return inst[0]?.name ?? "College";
}
