/**
 * C16 clinical training: rotations (a class posted to a ward for a period),
 * student postings, clinical duty attendance, and the procedure log book.
 *
 * This module owns `clinical_rotation`, `clinical_posting`,
 * `clinical_attendance` and `procedure_log`. Other chunks call the exported
 * read functions (C14 hall tickets use `getClinicalHoursShortages`; C9 hours uses `getClinicalHoursForEnrollments` and
 * `getClinicalAreaRowsForStudent`).
 *
 * Clinical duty is recorded here, not as C8 "clinical" attendance sessions:
 * recording the same duty in both places would count the hours twice.
 */

import { and, asc, desc, eq, inArray, ne, notInArray, or, sql, type SQL, type SQLWrapper } from "drizzle-orm";

import { db, withTransaction, type Tx } from "@/db";
import {
  batch,
  caseStudy,
  clinicalArea,
  clinicalAttendance,
  clinicalEvaluation,
  clinicalPosting,
  clinicalRotation,
  course,
  curriculumCourse,
  curriculumHours,
  enrollment,
  hospital,
  procedureLog,
  procedureMaster,
  programme,
  section,
  staff,
  student,
} from "@/db/schema";
import { HOSPITAL_DUTY } from "@/lib/attendance-rules";
import { recordAudit } from "@/lib/audit";
import { closedBatchProblem, markPassedOut } from "@/lib/batch-states";
import { assessmentShortfalls } from "@/lib/clinical-assessment-rules";
import { clearanceForStudents, getClearanceMode } from "@/lib/clinical-health";
import { queueRotationEmails, queueSupervisorEmails, type QueuedEmails } from "@/lib/clinical-notify";
import { clearanceAsOf, clearanceProblem } from "@/lib/clinical-health-rules";
import { isPendingMigration } from "@/lib/db-errors";
import { listProcedures, type ProcedureDTO } from "@/lib/clinical-setup";
import { toIsoDatePart } from "@/lib/clinical-rules";
import {
  OCCUPYING_POSTING_STATUSES,
  areaSeatsLeft,
  canReviewLog,
  clinicalHoursShortages,
  computeProcedureProgress,
  defaultRotationHours,
  dutyDateError,
  dutyHoursFor,
  findPostingClash,
  indiaDate,
  isOccupyingPosting,
  isWithinDates,
  laterPostingForCourse,
  logDateError,
  mergeEmailNotices,
  mouCoversPeriod,
  patientRefError,
  postingCompletionCheck,
  rescheduleError,
  rotationChanges,
  rotationPhase,
  roundClinicalHours,
  summariseDuty,
  validateRotationInput,
  type ClinicalHoursShortage,
  type CompletionCheck,
  type ProcedureProgressRow,
  type RotationPhase,
} from "@/lib/clinical-training-rules";
import type { ClinicalPlaceholderRow } from "@/lib/hours-rules";
import { todayKolkataIso } from "@/lib/leave-rules";
import { getMaster } from "@/lib/masters";
import { utcNowSql } from "@/lib/notice-rules";
import { studentNo } from "@/lib/roll-no";
import { rollNoShown } from "@/lib/roll-no";
import { getSetting } from "@/lib/settings";

/** A rule broken by a clinical write; the message is safe to show. */
export class ClinicalError extends Error {}

// ---- Masters -----------------------------------------------------------------

export type OptionDTO = { code: string; label: string };

export type ShiftOptionDTO = OptionDTO & { hours: number | null };

export async function getShiftOptions(includeInactive = false): Promise<ShiftOptionDTO[]> {
  const rows = await getMaster("clinical_shift", { includeInactive });
  return rows.map((r) => {
    const h = Number(r.extra?.hours);
    return { code: r.code, label: r.label, hours: Number.isFinite(h) && h > 0 ? h : null };
  });
}

const FALLBACK_LEVELS = [
  { code: "observed", label: "Observed", counts: false },
  { code: "assisted", label: "Assisted", counts: false },
  { code: "performed", label: "Performed independently", counts: true },
];

export type LevelOptionDTO = OptionDTO & { countsTowardRequired: boolean; isActive: boolean };

/** Procedure performance levels (master `procedure_level`), with a built-in fallback. */
export async function getProcedureLevels(): Promise<LevelOptionDTO[]> {
  const rows = await getMaster("procedure_level", { includeInactive: true });
  if (rows.length === 0) {
    return FALLBACK_LEVELS.map((l) => ({
      code: l.code,
      label: l.label,
      countsTowardRequired: l.counts,
      isActive: true,
    }));
  }
  return rows.map((r) => ({
    code: r.code,
    label: r.label,
    countsTowardRequired: r.extra?.counts_toward_required === true,
    isActive: r.isActive,
  }));
}

export type DutyStatusDTO = OptionDTO & { countsAsPresent: boolean; isActive: boolean };

/** Duty attendance statuses reuse the C8 `attendance_status` master; "hospital duty" is only for missed classes. */
export async function getDutyStatuses(): Promise<DutyStatusDTO[]> {
  const rows = await getMaster("attendance_status", { includeInactive: true });
  return rows.filter((r) => r.code !== HOSPITAL_DUTY).map((r) => ({
    code: r.code,
    label: r.label,
    countsAsPresent: r.extra?.counts_as_present === true,
    isActive: r.isActive,
  }));
}

async function getPresentCodes(): Promise<Set<string>> {
  const statuses = await getDutyStatuses();
  const set = new Set(statuses.filter((s) => s.countsAsPresent).map((s) => s.code));
  if (set.size === 0) set.add("present");
  return set;
}

// ---- Lookups -----------------------------------------------------------------

export async function getStaffIdForUser(userId: number): Promise<number | null> {
  const rows = await db
    .select({ staffId: staff.staffId })
    .from(staff)
    .where(eq(staff.userId, userId))
    .limit(1);
  return rows[0]?.staffId ?? null;
}

export async function getStudentIdForUser(userId: number): Promise<number | null> {
  const rows = await db
    .select({ studentId: student.studentId })
    .from(student)
    .where(eq(student.userId, userId))
    .limit(1);
  return rows[0]?.studentId ?? null;
}

export type StaffOptionDTO = { staffId: number; name: string; employeeCode: string };

export async function listSupervisorOptions(): Promise<StaffOptionDTO[]> {
  return db
    .select({ staffId: staff.staffId, name: staff.name, employeeCode: staff.employeeCode })
    .from(staff)
    .where(eq(staff.status, "active"))
    .orderBy(asc(staff.name));
}

export type BatchOptionDTO = {
  batchId: number;
  name: string;
  programmeId: number;
  programmeName: string;
  coordinatorStaffId: number | null;
  /** The programme's department. */
  deptId: number;
  passedOut: boolean;
};

/** Every batch in use, the passed-out ones marked: they are only for looking up. */
export async function listBatchOptions(): Promise<BatchOptionDTO[]> {
  const rows = await db
    .select({
      batchId: batch.batchId,
      name: batch.name,
      programmeId: batch.programmeId,
      programmeName: programme.name,
      coordinatorStaffId: batch.coordinatorStaffId,
      deptId: programme.deptId,
    })
    .from(batch)
    .innerJoin(programme, eq(programme.programmeId, batch.programmeId))
    .where(eq(batch.isActive, 1))
    .orderBy(asc(programme.name), desc(batch.startYear));
  return markPassedOut(rows);
}

export async function listSectionOptions(batchId: number) {
  return db
    .select({ sectionId: section.sectionId, name: section.name })
    .from(section)
    .where(and(eq(section.batchId, batchId), eq(section.isActive, 1)))
    .orderBy(asc(section.name));
}

export type CourseOptionDTO = {
  ccId: number;
  courseId: number;
  code: string;
  title: string;
  yearNo: number;
  clinicalHours: number;
};

/** The batch programme's courses, with their recommended clinical + internship hours. */
export async function listCourseOptionsForBatch(batchId: number): Promise<CourseOptionDTO[]> {
  const b = await db
    .select({ programmeId: batch.programmeId })
    .from(batch)
    .where(eq(batch.batchId, batchId))
    .limit(1);
  if (!b[0]) return [];
  const [rows, components] = await Promise.all([
    db
      .select({
        ccId: curriculumCourse.ccId,
        courseId: course.courseId,
        code: course.code,
        title: course.title,
        yearNo: curriculumCourse.yearNo,
      })
      .from(curriculumCourse)
      .innerJoin(course, eq(course.courseId, curriculumCourse.courseId))
      .where(and(eq(curriculumCourse.programmeId, b[0].programmeId), eq(curriculumCourse.isActive, 1)))
      .orderBy(asc(curriculumCourse.yearNo), asc(curriculumCourse.sortOrder), asc(course.code)),
    getMaster("hour_component", { includeInactive: true }),
  ]);
  if (rows.length === 0) return [];
  const clinicalIds = components
    .filter((c) => ["clinical", "internship"].includes(c.code.toLowerCase()))
    .map((c) => c.valueId);
  const hours = clinicalIds.length
    ? await db
        .select({ ccId: curriculumHours.ccId, h: curriculumHours.recommendedHours })
        .from(curriculumHours)
        .where(
          and(
            inArray(curriculumHours.ccId, rows.map((r) => r.ccId)),
            inArray(curriculumHours.componentId, clinicalIds),
          ),
        )
    : [];
  const byCc = new Map<number, number>();
  for (const h of hours) byCc.set(h.ccId, (byCc.get(h.ccId) ?? 0) + h.h);
  return rows.map((r) => ({ ...r, clinicalHours: byCc.get(r.ccId) ?? 0 }));
}

// ---- Rotations ---------------------------------------------------------------

export type RotationDTO = {
  rotationId: number;
  areaId: number;
  areaName: string;
  areaCapacity: number;
  hospitalId: number;
  hospitalName: string;
  ccId: number | null;
  courseId: number | null;
  courseCode: string | null;
  courseTitle: string | null;
  batchId: number;
  batchName: string;
  programmeId: number;
  /** The batch's coordinator, who may plan its rotations (`clinical.posting.coordinate`). */
  coordinatorStaffId: number | null;
  sectionId: number | null;
  sectionName: string | null;
  supervisorStaffId: number | null;
  supervisorName: string | null;
  startDate: string;
  endDate: string;
  shiftCode: string | null;
  hoursPerDay: number;
  hoursRequired: number;
  status: string;
  remarks: string | null;
  phase: RotationPhase;
  studentCount: number;
};

function rotationSelect() {
  return db
    .select({
      rotationId: clinicalRotation.rotationId,
      areaId: clinicalRotation.areaId,
      areaName: clinicalArea.name,
      areaCapacity: clinicalArea.studentCapacity,
      hospitalId: hospital.hospitalId,
      hospitalName: hospital.name,
      ccId: clinicalRotation.ccId,
      courseId: course.courseId,
      courseCode: course.code,
      courseTitle: course.title,
      batchId: clinicalRotation.batchId,
      batchName: batch.name,
      programmeId: batch.programmeId,
      coordinatorStaffId: batch.coordinatorStaffId,
      sectionId: clinicalRotation.sectionId,
      sectionName: section.name,
      supervisorStaffId: clinicalRotation.supervisorStaffId,
      supervisorName: staff.name,
      startDate: clinicalRotation.startDate,
      endDate: clinicalRotation.endDate,
      shiftCode: clinicalRotation.shiftCode,
      hoursPerDay: clinicalRotation.hoursPerDay,
      hoursRequired: clinicalRotation.hoursRequired,
      status: clinicalRotation.status,
      remarks: clinicalRotation.remarks,
      studentCount: sql<number>`(
        SELECT COUNT(*) FROM clinical_posting cp
        WHERE cp.rotation_id = ${clinicalRotation.rotationId} AND cp.status IN ('active', 'completed')
      )`,
    })
    .from(clinicalRotation)
    .innerJoin(clinicalArea, eq(clinicalArea.areaId, clinicalRotation.areaId))
    .innerJoin(hospital, eq(hospital.hospitalId, clinicalArea.hospitalId))
    .innerJoin(batch, eq(batch.batchId, clinicalRotation.batchId))
    .leftJoin(section, eq(section.sectionId, clinicalRotation.sectionId))
    .leftJoin(curriculumCourse, eq(curriculumCourse.ccId, clinicalRotation.ccId))
    .leftJoin(course, eq(course.courseId, curriculumCourse.courseId))
    .leftJoin(staff, eq(staff.staffId, clinicalRotation.supervisorStaffId));
}

type RotationRow = Awaited<ReturnType<ReturnType<typeof rotationSelect>["execute"]>>[number];

function toRotationDTO(r: RotationRow, todayIso: string): RotationDTO {
  const startDate = toIsoDatePart(r.startDate) ?? r.startDate;
  const endDate = toIsoDatePart(r.endDate) ?? r.endDate;
  return {
    ...r,
    startDate,
    endDate,
    hoursPerDay: Number(r.hoursPerDay) || 0,
    studentCount: Number(r.studentCount) || 0,
    phase: rotationPhase({ status: r.status, startDate, endDate }, todayIso),
  };
}

export type RotationFilters = {
  phase?: RotationPhase | "all" | "current";
  batchId?: number | null;
  hospitalId?: number | null;
  supervisorStaffId?: number | null;
};

export async function listRotations(filters: RotationFilters = {}): Promise<RotationDTO[]> {
  const today = todayKolkataIso();
  const conds = [];
  if (filters.batchId) conds.push(eq(clinicalRotation.batchId, filters.batchId));
  if (filters.hospitalId) conds.push(eq(clinicalArea.hospitalId, filters.hospitalId));
  if (filters.supervisorStaffId) {
    conds.push(eq(clinicalRotation.supervisorStaffId, filters.supervisorStaffId));
  }
  const phase = filters.phase ?? "current";
  if (phase === "cancelled") conds.push(eq(clinicalRotation.status, "cancelled"));
  else if (phase !== "all") conds.push(eq(clinicalRotation.status, "active"));
  if (phase === "current") conds.push(sql`${clinicalRotation.endDate} >= ${today}`);
  if (phase === "upcoming") conds.push(sql`${clinicalRotation.startDate} > ${today}`);
  if (phase === "completed") conds.push(sql`${clinicalRotation.endDate} < ${today}`);
  if (phase === "ongoing") {
    conds.push(sql`${clinicalRotation.startDate} <= ${today}`);
    conds.push(sql`${clinicalRotation.endDate} >= ${today}`);
  }

  const rows = await rotationSelect()
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(
      phase === "completed" || phase === "all"
        ? desc(clinicalRotation.startDate)
        : asc(clinicalRotation.startDate),
      asc(hospital.name),
      asc(clinicalArea.name),
    )
    .limit(500);
  return rows.map((r) => toRotationDTO(r, today));
}

/** Department of a posting's student: their enrollment's batch's programme. */
export const postingDeptExpr = sql<number | null>`(
  SELECT p.dept_id FROM enrollment e
  INNER JOIN batch b ON b.batch_id = e.batch_id
  INNER JOIN programme p ON p.programme_id = b.programme_id
  WHERE e.enrollment_id = ${clinicalPosting.enrollmentId}
)`;

/** Department of a rotation's batch's programme. */
export const rotationDeptExpr = sql<number | null>`(
  SELECT p.dept_id FROM batch b
  INNER JOIN programme p ON p.programme_id = b.programme_id
  WHERE b.batch_id = ${clinicalRotation.batchId}
)`;

/**
 * Who a clinical queue reaches: with neither a supervisor nor departments,
 * everything (undefined); otherwise what the supervisor supervises or what
 * belongs to the departments. Callers that may not see everything must pass one.
 */
export function reachCondition(
  supervisorExpr: SQLWrapper,
  deptExpr: SQLWrapper,
  supervisorStaffId: number | null | undefined,
  deptIds: readonly number[] | undefined,
): SQL | undefined {
  const parts: SQL[] = [];
  if (supervisorStaffId) parts.push(sql`${supervisorExpr} = ${supervisorStaffId}`);
  if (deptIds && deptIds.length > 0) parts.push(inArray(deptExpr, [...deptIds]));
  return parts.length === 0 ? undefined : parts.length === 1 ? parts[0] : or(...parts);
}

export async function getRotation(rotationId: number): Promise<RotationDTO | null> {
  const rows = await rotationSelect()
    .where(eq(clinicalRotation.rotationId, rotationId))
    .limit(1);
  return rows[0] ? toRotationDTO(rows[0], todayKolkataIso()) : null;
}

/** Active rotations a staff member supervises that run on `dateIso`. */
export async function listRotationsOnDate(params: {
  dateIso: string;
  supervisorStaffId?: number | null;
  /** Also the rotations of these departments' batches (a department head's). */
  deptIds?: readonly number[];
}): Promise<RotationDTO[]> {
  const conds = [
    eq(clinicalRotation.status, "active"),
    sql`${clinicalRotation.startDate} <= ${params.dateIso}`,
    sql`${clinicalRotation.endDate} >= ${params.dateIso}`,
  ];
  const reach = reachCondition(clinicalRotation.supervisorStaffId, rotationDeptExpr, params.supervisorStaffId, params.deptIds);
  if (reach) conds.push(reach);
  const rows = await rotationSelect()
    .where(and(...conds))
    .orderBy(asc(hospital.name), asc(clinicalArea.name));
  return rows.map((r) => toRotationDTO(r, todayKolkataIso()));
}

export type RotationFormInput = {
  areaId: number;
  batchId: number;
  sectionId: number | null;
  ccId: number | null;
  supervisorStaffId: number | null;
  startDate: string;
  endDate: string;
  shiftCode: string | null;
  hoursPerDay: number;
  hoursRequired: number;
  remarks: string | null;
  postWholeClass: boolean;
};

/** Postings that hold the student's dates and a ward seat: running and signed off. */
function occupying() {
  return inArray(clinicalPosting.status, [...OCCUPYING_POSTING_STATUSES]);
}

async function lockArea(tx: Tx, areaId: number) {
  await tx.execute(sql`SELECT area_id FROM clinical_area WHERE area_id = ${areaId} FOR UPDATE`);
}

async function assertRotationRefs(tx: Tx, input: RotationFormInput) {
  const err = validateRotationInput(input);
  if (err) throw new ClinicalError(err);

  const area = await tx
    .select({
      isActive: clinicalArea.isActive,
      hospitalActive: hospital.isActive,
      hospitalName: hospital.name,
      mouStartDate: hospital.mouStartDate,
      mouValidTill: hospital.mouValidTill,
    })
    .from(clinicalArea)
    .innerJoin(hospital, eq(hospital.hospitalId, clinicalArea.hospitalId))
    .where(eq(clinicalArea.areaId, input.areaId))
    .limit(1);
  if (!area[0] || area[0].isActive !== 1 || area[0].hospitalActive !== 1) {
    throw new ClinicalError("Choose an active clinical area in an active hospital.");
  }
  if (!mouCoversPeriod(area[0].mouStartDate, area[0].mouValidTill, input.startDate, input.endDate)) {
    throw new ClinicalError(
      `${area[0].hospitalName}'s MoU does not cover the whole rotation. Renew or extend the MoU first, or shorten the rotation.`,
    );
  }

  const b = await tx
    .select({ programmeId: batch.programmeId })
    .from(batch)
    .where(eq(batch.batchId, input.batchId))
    .limit(1);
  if (!b[0]) throw new ClinicalError("Choose a batch.");
  const closed = await closedBatchProblem(input.batchId, tx);
  if (closed) throw new ClinicalError(closed);

  if (input.sectionId) {
    const s = await tx
      .select({ batchId: section.batchId })
      .from(section)
      .where(eq(section.sectionId, input.sectionId))
      .limit(1);
    if (s[0]?.batchId !== input.batchId) throw new ClinicalError("The section is not in this batch.");
  }
  if (input.ccId) {
    const cc = await tx
      .select({ programmeId: curriculumCourse.programmeId })
      .from(curriculumCourse)
      .where(eq(curriculumCourse.ccId, input.ccId))
      .limit(1);
    if (cc[0]?.programmeId !== b[0].programmeId) {
      throw new ClinicalError("The course is not in this batch's programme.");
    }
  }
  if (input.supervisorStaffId) {
    const s = await tx
      .select({ status: staff.status })
      .from(staff)
      .where(eq(staff.staffId, input.supervisorStaffId))
      .limit(1);
    if (s[0]?.status !== "active") throw new ClinicalError("Choose an active staff member as supervisor.");
  }
}

/** Creates a rotation; with `postWholeClass` it also posts every eligible student. */
export async function createRotation(
  input: RotationFormInput,
  userId: number,
): Promise<{ rotationId: number } & PostResult> {
  const shifts = await getShiftOptions(true);
  return withTransaction(async (tx) => {
    await lockArea(tx, input.areaId);
    await assertRotationRefs(tx, input);

    const [res] = await tx.insert(clinicalRotation).values({
      areaId: input.areaId,
      ccId: input.ccId,
      batchId: input.batchId,
      sectionId: input.sectionId,
      supervisorStaffId: input.supervisorStaffId,
      startDate: input.startDate,
      endDate: input.endDate,
      shiftCode: input.shiftCode,
      hoursPerDay: input.hoursPerDay.toFixed(2),
      hoursRequired: input.hoursRequired,
      remarks: input.remarks,
      createdBy: userId,
    });
    const rotationId = Number(res.insertId);

    await recordAudit(
      {
        userId,
        action: "clinical.rotation.create",
        entityName: "clinical_rotation",
        entityId: rotationId,
        newValue: { ...input },
      },
      tx,
    );

    let result: PostResult = { posted: 0, skipped: [], warnings: [], ...NO_EMAILS };
    if (input.postWholeClass) {
      const eligible = await loadClassEnrollments(tx, input.batchId, input.sectionId);
      result = await postEnrollments(tx, rotationId, eligible.map((e) => e.enrollmentId), userId, {
        skipProblems: true,
      });
    }
    // Posting students emails the supervisor already; without any, tell them about the rotation itself.
    if (result.posted === 0 && input.supervisorStaffId) {
      const emails = await queueSupervisorEmails(tx, {
        rotationId,
        previousStaffId: null,
        studentIds: [],
        lastDay: input.endDate,
        shiftLabel: shifts.find((s) => s.code === input.shiftCode)?.label ?? null,
        userId,
        todayIso: todayKolkataIso(),
      });
      result = { ...result, ...emails };
    }
    return { rotationId, ...result };
  });
}

/** Edits the parts of a rotation that do not move students: supervisor, hours, shift and remarks. The students posted and the supervisors concerned are emailed what changed. */
export async function updateRotation(
  rotationId: number,
  input: {
    supervisorStaffId: number | null;
    hoursRequired: number;
    hoursPerDay: number;
    shiftCode: string | null;
    remarks: string | null;
  },
  userId: number,
): Promise<QueuedEmails> {
  // Same locks as posting, so nobody is posted under the old supervisor meanwhile
  // and a double click emails once.
  const areaId = await rotationAreaId(rotationId);
  const shifts = await getShiftOptions(true);
  return withTransaction(async (tx) => {
    await lockArea(tx, areaId);
    const [rot] = await tx
      .select()
      .from(clinicalRotation)
      .where(eq(clinicalRotation.rotationId, rotationId))
      .for("update");
    if (!rot) throw new ClinicalError("Rotation not found.");
    if (rot.status !== "active") throw new ClinicalError("A cancelled rotation cannot be edited.");
    const err = validateRotationInput({
      startDate: toIsoDatePart(rot.startDate) ?? rot.startDate,
      endDate: toIsoDatePart(rot.endDate) ?? rot.endDate,
      hoursPerDay: input.hoursPerDay,
      hoursRequired: input.hoursRequired,
    });
    if (err) throw new ClinicalError(err);
    if (input.supervisorStaffId && input.supervisorStaffId !== rot.supervisorStaffId) {
      const s = await tx
        .select({ status: staff.status })
        .from(staff)
        .where(eq(staff.staffId, input.supervisorStaffId))
        .limit(1);
      if (s[0]?.status !== "active") {
        throw new ClinicalError("Choose an active staff member as supervisor.");
      }
    }

    await tx
      .update(clinicalRotation)
      .set({
        supervisorStaffId: input.supervisorStaffId,
        hoursRequired: input.hoursRequired,
        hoursPerDay: input.hoursPerDay.toFixed(2),
        shiftCode: input.shiftCode,
        remarks: input.remarks,
        updatedAt: utcNowSql(),
      })
      .where(eq(clinicalRotation.rotationId, rotationId));
    await tx
      .update(clinicalPosting)
      .set({
        supervisorStaffId: input.supervisorStaffId,
        hoursRequired: input.hoursRequired,
        shift: input.shiftCode,
        updatedAt: utcNowSql(),
      })
      .where(and(eq(clinicalPosting.rotationId, rotationId), eq(clinicalPosting.status, "active")));

    await recordAudit(
      {
        userId,
        action: "clinical.rotation.update",
        entityName: "clinical_rotation",
        entityId: rotationId,
        oldValue: {
          supervisorStaffId: rot.supervisorStaffId,
          hoursRequired: rot.hoursRequired,
          hoursPerDay: rot.hoursPerDay,
          shiftCode: rot.shiftCode,
          remarks: rot.remarks,
        },
        newValue: input,
      },
      tx,
    );
    const supervisorChanged = input.supervisorStaffId !== rot.supervisorStaffId;
    const staffIds = [rot.supervisorStaffId, input.supervisorStaffId].filter((id): id is number => id !== null);
    const names = new Map(
      supervisorChanged
        ? (
            await tx.select({ id: staff.staffId, name: staff.name }).from(staff).where(inArray(staff.staffId, staffIds))
          ).map((s) => [s.id, s.name])
        : [],
    );
    const details = (d: { shiftCode: string | null; supervisorStaffId: number | null; hoursPerDay: number; hoursRequired: number }) => ({
      shift: shifts.find((s) => s.code === d.shiftCode)?.label ?? d.shiftCode,
      supervisor: d.supervisorStaffId === null ? null : (names.get(d.supervisorStaffId) ?? null),
      hoursPerDay: Number(d.hoursPerDay.toFixed(2)),
      hoursRequired: d.hoursRequired,
    });
    const changes = rotationChanges(details({ ...rot, hoursPerDay: Number(rot.hoursPerDay) }), details(input));
    if (changes.length === 0 && !supervisorChanged) return NO_EMAILS;

    const posted = await tx
      .select({ studentId: enrollment.studentId })
      .from(clinicalPosting)
      .innerJoin(enrollment, eq(enrollment.enrollmentId, clinicalPosting.enrollmentId))
      .where(and(eq(clinicalPosting.rotationId, rotationId), eq(clinicalPosting.status, "active")));
    const common = {
      rotationId,
      lastDay: rot.endDate,
      shiftLabel: details(input).shift,
      userId,
      todayIso: todayKolkataIso(),
    };
    const emails = await queueRotationEmails(tx, {
      ...common,
      event: "details_changed",
      students: posted,
      studentsOnly: supervisorChanged,
      variables: { changes: changes.join("\n") },
    });
    if (!supervisorChanged) return emails;
    const supervisors = await queueSupervisorEmails(tx, {
      ...common,
      previousStaffId: rot.supervisorStaffId,
      studentIds: posted.map((p) => p.studentId),
    });
    return {
      outboxIds: [...emails.outboxIds, ...supervisors.outboxIds],
      notice: mergeEmailNotices(emails.notice, supervisors.notice),
    };
  });
}

/** First and last dates that work is recorded on for a rotation's active and signed-off postings. */
async function recordedWorkDates(
  tx: Tx,
  postingIds: number[],
): Promise<{ recordedFrom: string | null; recordedTo: string | null }> {
  if (postingIds.length === 0) return { recordedFrom: null, recordedTo: null };
  const span = (col: typeof clinicalAttendance.dutyDate | typeof procedureLog.performedOn | typeof clinicalEvaluation.evalDate | typeof caseStudy.submittedOn) => ({
    from: sql<string | null>`MIN(${col})`,
    to: sql<string | null>`MAX(${col})`,
  });
  const [duty, logs, evals, work] = [
    await tx.select(span(clinicalAttendance.dutyDate)).from(clinicalAttendance).where(inArray(clinicalAttendance.postingId, postingIds)),
    await tx
      .select(span(procedureLog.performedOn))
      .from(procedureLog)
      .where(and(inArray(procedureLog.postingId, postingIds), inArray(procedureLog.status, ["pending", "verified"]))),
    await tx.select(span(clinicalEvaluation.evalDate)).from(clinicalEvaluation).where(inArray(clinicalEvaluation.postingId, postingIds)),
    await tx
      .select(span(caseStudy.submittedOn))
      .from(caseStudy)
      .where(and(inArray(caseStudy.postingId, postingIds), ne(caseStudy.status, "withdrawn"))),
  ].map((r) => ({ from: toIsoDatePart(r[0]?.from), to: toIsoDatePart(r[0]?.to) }));
  const dates = (list: Array<string | null>) => list.filter((d): d is string => d !== null).sort();
  return {
    recordedFrom: dates([duty.from, logs.from, evals.from, work.from])[0] ?? null,
    // Evaluations and case studies may come after the last duty day, so only duty and log entries hold the end.
    recordedTo: dates([duty.to, logs.to]).at(-1) ?? null,
  };
}

/**
 * Moves a rotation and its active postings to new dates. Signed-off postings
 * keep their own. Refused as a whole when recorded work would fall outside, the
 * MoU does not cover the dates, a student is posted elsewhere on them, the ward
 * is full, or a student would no longer be health-cleared (C16c) without an override.
 */
export async function rescheduleRotation(params: {
  rotationId: number;
  startDate: string;
  endDate: string;
  /** Set the required hours from the new dates (Monday–Saturday duty days × hours per day). */
  recalculateHours: boolean;
  /** Move students whose clearance does not hold for the new dates; the caller checks the permission. */
  healthOverride: boolean;
  reason: string;
  userId: number;
}): Promise<{
  moved: number;
  keptSignedOff: number;
  hoursRequired: number;
  warnings: string[];
} & QueuedEmails> {
  const areaId = await rotationAreaId(params.rotationId);
  const shifts = await getShiftOptions(true);
  return withTransaction(async (tx) => {
    await lockArea(tx, areaId);
    const [rot] = await tx
      .select()
      .from(clinicalRotation)
      .where(eq(clinicalRotation.rotationId, params.rotationId))
      .for("update");
    if (!rot) throw new ClinicalError("Rotation not found.");
    const postings = await tx
      .select({
        postingId: clinicalPosting.postingId,
        enrollmentId: clinicalPosting.enrollmentId,
        studentId: student.studentId,
        name: student.name,
        status: clinicalPosting.status,
      })
      .from(clinicalPosting)
      .innerJoin(enrollment, eq(enrollment.enrollmentId, clinicalPosting.enrollmentId))
      .innerJoin(student, eq(student.studentId, enrollment.studentId))
      .where(and(eq(clinicalPosting.rotationId, params.rotationId), occupying()))
      .for("update");
    const active = postings.filter((p) => p.status === "active");
    const activeIds = active.map((p) => p.postingId);

    const current = {
      startDate: toIsoDatePart(rot.startDate) ?? rot.startDate,
      endDate: toIsoDatePart(rot.endDate) ?? rot.endDate,
    };
    const next = { startDate: params.startDate, endDate: params.endDate };
    const hoursPerDay = Number(rot.hoursPerDay) || 0;
    const problem = rescheduleError({
      status: rot.status,
      current,
      next,
      hoursPerDay,
      hoursRequired: rot.hoursRequired,
      ...(await recordedWorkDates(tx, postings.map((p) => p.postingId))),
    });
    if (problem) throw new ClinicalError(problem);
    const hoursRequired = params.recalculateHours
      ? defaultRotationHours(next.startDate, next.endDate, hoursPerDay)
      : rot.hoursRequired;

    // Shortening a rotation needs no new seat, MoU cover or free dates.
    const grows = !isWithinDates(next, current);
    const [area] = await tx
      .select({
        name: clinicalArea.name,
        capacity: clinicalArea.studentCapacity,
        hospitalName: hospital.name,
        mouStartDate: hospital.mouStartDate,
        mouValidTill: hospital.mouValidTill,
      })
      .from(clinicalArea)
      .innerJoin(hospital, eq(hospital.hospitalId, clinicalArea.hospitalId))
      .where(eq(clinicalArea.areaId, rot.areaId));
    if (grows && !mouCoversPeriod(area.mouStartDate, area.mouValidTill, next.startDate, next.endDate)) {
      throw new ClinicalError(
        `${area.hospitalName}'s MoU does not cover the new dates. Renew or extend the MoU first.`,
      );
    }
    if (grows && active.length) {
      const others = await tx
        .select({
          postingId: clinicalPosting.postingId,
          enrollmentId: clinicalPosting.enrollmentId,
          areaId: clinicalPosting.areaId,
          startDate: clinicalPosting.startDate,
          endDate: clinicalPosting.endDate,
          status: clinicalPosting.status,
          areaName: clinicalArea.name,
        })
        .from(clinicalPosting)
        .innerJoin(clinicalArea, eq(clinicalArea.areaId, clinicalPosting.areaId))
        .where(
          and(
            occupying(),
            notInArray(clinicalPosting.postingId, activeIds),
            or(
              eq(clinicalPosting.areaId, rot.areaId),
              inArray(clinicalPosting.enrollmentId, active.map((p) => p.enrollmentId)),
            ),
            sql`${clinicalPosting.startDate} <= ${next.endDate}`,
            sql`${clinicalPosting.endDate} >= ${next.startDate}`,
          ),
        );
      const clashes = active.flatMap((p) => {
        const c = findPostingClash(
          others.filter((o) => o.enrollmentId === p.enrollmentId),
          next.startDate,
          next.endDate,
        );
        return c ? [`${p.name} (${c.areaName})`] : [];
      });
      if (clashes.length) {
        const more = clashes.length > 5 ? ` and ${clashes.length - 5} more` : "";
        throw new ClinicalError(
          `The new dates overlap another posting of ${clashes.slice(0, 5).join(", ")}${more}. Withdraw or move those postings first.`,
        );
      }
      const left = areaSeatsLeft(
        area.capacity,
        others.filter((o) => o.areaId === rot.areaId),
        next.startDate,
        next.endDate,
      );
      if (active.length > left) {
        throw new ClinicalError(
          `${area.name} has ${left} seat${left === 1 ? "" : "s"} for these students on the new dates (capacity ${area.capacity}); this rotation needs ${active.length}.`,
        );
      }
    }

    const warnings: string[] = [];
    const overridden: Array<{ enrollmentId: number; issues: string[] }> = [];
    const mode = await getClearanceMode();
    if (mode !== "off" && active.length) {
      const today = todayKolkataIso();
      const ids = active.map((p) => p.studentId);
      const before = await clearanceForStudents(tx, ids, clearanceAsOf(current.startDate, today), current.endDate);
      const after = await clearanceForStudents(tx, ids, clearanceAsOf(next.startDate, today), next.endDate);
      for (const p of active) {
        const was = before?.get(p.studentId);
        const now = after?.get(p.studentId);
        if (!was || !now) continue;
        for (const w of now.warnings) if (!was.warnings.includes(w)) warnings.push(`${p.name}: ${w}.`);
        // Someone already posted with an override is not asked for again.
        if (now.cleared || !was.cleared) continue;
        const text = clearanceProblem(p.name, now.issues);
        if (mode === "block" && !params.healthOverride) {
          throw new ClinicalError(`On the new dates ${text} Record a newer certificate or dose first, or choose other dates.`);
        }
        warnings.push(text);
        if (mode === "block") overridden.push({ enrollmentId: p.enrollmentId, issues: now.issues });
      }
    }

    const now = utcNowSql();
    await tx
      .update(clinicalRotation)
      .set({ ...next, hoursRequired, updatedAt: now })
      .where(eq(clinicalRotation.rotationId, params.rotationId));
    if (activeIds.length) {
      await tx
        .update(clinicalPosting)
        .set({ ...next, hoursRequired, updatedAt: now })
        .where(inArray(clinicalPosting.postingId, activeIds));
    }
    await recordAudit(
      {
        userId: params.userId,
        action: "clinical.rotation.reschedule",
        entityName: "clinical_rotation",
        entityId: params.rotationId,
        oldValue: { ...current, hoursRequired: rot.hoursRequired },
        newValue: {
          ...next,
          hoursRequired,
          reason: params.reason,
          postingIds: activeIds,
          ...(overridden.length ? { healthOverride: overridden } : {}),
        },
      },
      tx,
    );
    const emails = await queueRotationEmails(tx, {
      event: "dates_changed",
      rotationId: params.rotationId,
      students: active,
      lastDay: current.endDate > next.endDate ? current.endDate : next.endDate,
      shiftLabel: shifts.find((s) => s.code === rot.shiftCode)?.label ?? null,
      variables: {
        new_start: indiaDate(next.startDate),
        new_end: indiaDate(next.endDate),
        old_start: indiaDate(current.startDate),
        old_end: indiaDate(current.endDate),
        reason: params.reason,
      },
      userId: params.userId,
      todayIso: todayKolkataIso(),
    });
    return {
      moved: active.length,
      keptSignedOff: postings.length - active.length,
      hoursRequired,
      warnings,
      ...emails,
    };
  });
}

/** Cancels a rotation and its active postings. Attendance and log entries are kept. */
export async function cancelRotation(rotationId: number, reason: string, userId: number): Promise<QueuedEmails> {
  // Same locks as posting and rescheduling, so nobody is posted to a rotation
  // while it is cancelled and a double click cancels (and emails) once.
  const areaId = await rotationAreaId(rotationId);
  const shifts = await getShiftOptions(true);
  return withTransaction(async (tx) => {
    await lockArea(tx, areaId);
    const [rot] = await tx
      .select()
      .from(clinicalRotation)
      .where(eq(clinicalRotation.rotationId, rotationId))
      .for("update");
    if (!rot) throw new ClinicalError("Rotation not found.");
    if (rot.status === "cancelled") throw new ClinicalError("The rotation is already cancelled.");
    const active = await tx
      .select({
        postingId: clinicalPosting.postingId,
        studentId: enrollment.studentId,
        startDate: clinicalPosting.startDate,
        endDate: clinicalPosting.endDate,
      })
      .from(clinicalPosting)
      .innerJoin(enrollment, eq(enrollment.enrollmentId, clinicalPosting.enrollmentId))
      .where(and(eq(clinicalPosting.rotationId, rotationId), eq(clinicalPosting.status, "active")))
      .for("update");
    const now = utcNowSql();
    await tx
      .update(clinicalRotation)
      .set({
        status: "cancelled",
        remarks: [rot.remarks, `Cancelled: ${reason}`].filter(Boolean).join(" | ").slice(0, 500),
        updatedAt: now,
      })
      .where(eq(clinicalRotation.rotationId, rotationId));
    await tx
      .update(clinicalPosting)
      .set({ status: "cancelled", updatedAt: now })
      .where(and(eq(clinicalPosting.rotationId, rotationId), eq(clinicalPosting.status, "active")));
    await recordAudit(
      {
        userId,
        action: "clinical.rotation.cancel",
        entityName: "clinical_rotation",
        entityId: rotationId,
        oldValue: { status: rot.status },
        newValue: { status: "cancelled", reason },
      },
      tx,
    );
    return queueRotationEmails(tx, {
      event: "cancelled",
      rotationId,
      // A reopened posting can have dates of its own.
      students: active.map((p) => ({
        studentId: p.studentId,
        variables: postingDates(p),
      })),
      lastDay: [rot.endDate, ...active.map((p) => p.endDate ?? rot.endDate)].sort().at(-1)!,
      shiftLabel: shifts.find((s) => s.code === rot.shiftCode)?.label ?? null,
      variables: { reason },
      userId,
      todayIso: todayKolkataIso(),
    });
  });
}

// ---- Postings ----------------------------------------------------------------

type ClassEnrollment = {
  enrollmentId: number;
  studentId: number;
  name: string;
  admissionNo: string;
  rollNo: string | null;
  sectionName: string | null;
};

async function loadClassEnrollments(
  exec: Tx | typeof db,
  batchId: number,
  sectionId: number | null,
): Promise<ClassEnrollment[]> {
  const conds = [eq(enrollment.batchId, batchId), eq(enrollment.status, "active")];
  if (sectionId) conds.push(eq(enrollment.sectionId, sectionId));
  return exec
    .select({
      enrollmentId: enrollment.enrollmentId,
      studentId: student.studentId,
      name: student.name,
      admissionNo: student.admissionNo,
      rollNo: rollNoShown,
      sectionName: section.name,
    })
    .from(enrollment)
    .innerJoin(student, eq(student.studentId, enrollment.studentId))
    .leftJoin(section, eq(section.sectionId, enrollment.sectionId))
    .where(and(...conds))
    .orderBy(asc(rollNoShown), asc(student.name));
}

async function postEnrollments(
  tx: Tx,
  rotationId: number,
  enrollmentIds: number[],
  userId: number,
  options: {
    skipProblems: boolean;
    /** Reason for posting students whose health clearance is incomplete (C16c); checked by the caller. */
    healthOverride?: string | null;
  },
): Promise<PostResult> {
  const rotRows = await tx
    .select()
    .from(clinicalRotation)
    .where(eq(clinicalRotation.rotationId, rotationId))
    .limit(1);
  const rot = rotRows[0];
  if (!rot) throw new ClinicalError("Rotation not found.");
  if (rot.status !== "active") throw new ClinicalError("Students cannot be posted to a cancelled rotation.");
  const start = toIsoDatePart(rot.startDate) ?? rot.startDate;
  const end = toIsoDatePart(rot.endDate) ?? rot.endDate;

  const ids = [...new Set(enrollmentIds)];
  if (ids.length === 0) return { posted: 0, skipped: [], warnings: [], ...NO_EMAILS };

  const classRows = await loadClassEnrollments(tx, rot.batchId, rot.sectionId);
  const inClass = new Map(classRows.map((e) => [e.enrollmentId, e]));

  const existing = await tx
    .select({
      postingId: clinicalPosting.postingId,
      enrollmentId: clinicalPosting.enrollmentId,
      rotationId: clinicalPosting.rotationId,
      startDate: clinicalPosting.startDate,
      endDate: clinicalPosting.endDate,
      status: clinicalPosting.status,
    })
    .from(clinicalPosting)
    .where(and(inArray(clinicalPosting.enrollmentId, ids), occupying()));

  const skipped: string[] = [];
  const toPost: number[] = [];
  for (const id of ids) {
    const who = inClass.get(id);
    const problem = !who
      ? `Enrollment ${id} is not an active student of this class.`
      : existing.some((p) => p.enrollmentId === id && p.rotationId === rotationId)
        ? `${who.name} is already posted to this rotation.`
        : findPostingClash(
              existing.filter((p) => p.enrollmentId === id),
              start,
              end,
            )
          ? `${who.name} already has a posting on these dates.`
          : null;
    if (problem) {
      if (!options.skipProblems) throw new ClinicalError(problem);
      skipped.push(problem);
      continue;
    }
    toPost.push(id);
  }
  if (toPost.length === 0) return { posted: 0, skipped, warnings: [], ...NO_EMAILS };

  // C16c: health and vaccination clearance, as of the day the student would start.
  const warnings: string[] = [];
  const overridden: Array<{ enrollmentId: number; issues: string[] }> = [];
  const mode = await getClearanceMode();
  if (mode !== "off") {
    const clearance = await clearanceForStudents(
      tx,
      toPost.map((id) => inClass.get(id)!.studentId),
      clearanceAsOf(start, todayKolkataIso()),
      end,
    );
    if (clearance) {
      const keep: number[] = [];
      for (const id of toPost) {
        const who = inClass.get(id)!;
        const res = clearance.get(who.studentId);
        for (const w of res?.warnings ?? []) warnings.push(`${who.name}: ${w}.`);
        if (!res || res.cleared) {
          keep.push(id);
          continue;
        }
        const problem = clearanceProblem(who.name, res.issues);
        if (mode === "warn") {
          warnings.push(problem);
          keep.push(id);
        } else if (options.healthOverride) {
          overridden.push({ enrollmentId: id, issues: res.issues });
          keep.push(id);
        } else if (!options.skipProblems) {
          throw new ClinicalError(
            `${problem} Record the missing vaccinations or checkups first, or ask someone who may override health clearance to post them.`,
          );
        } else {
          skipped.push(problem);
        }
      }
      toPost.splice(0, toPost.length, ...keep);
    }
  }
  if (toPost.length === 0) return { posted: 0, skipped, warnings, ...NO_EMAILS };

  const area = await tx
    .select({ capacity: clinicalArea.studentCapacity, name: clinicalArea.name })
    .from(clinicalArea)
    .where(eq(clinicalArea.areaId, rot.areaId))
    .limit(1);
  const spans = await tx
    .select({ startDate: clinicalPosting.startDate, endDate: clinicalPosting.endDate })
    .from(clinicalPosting)
    .where(
      and(
        eq(clinicalPosting.areaId, rot.areaId),
        occupying(),
        sql`${clinicalPosting.startDate} <= ${end}`,
        sql`${clinicalPosting.endDate} >= ${start}`,
      ),
    );
  const left = areaSeatsLeft(area[0]?.capacity ?? 0, spans, start, end);
  if (toPost.length > left) {
    const msg = `${area[0]?.name ?? "The area"} has ${left} seat${left === 1 ? "" : "s"} left on these dates (capacity ${area[0]?.capacity ?? 0}).`;
    if (!options.skipProblems) throw new ClinicalError(`${msg} You tried to post ${toPost.length}.`);
    for (const id of toPost.slice(left)) {
      skipped.push(`${inClass.get(id)?.name ?? id}: no seat left — ${msg}`);
    }
    toPost.length = left;
  }
  if (toPost.length === 0) return { posted: 0, skipped, warnings, ...NO_EMAILS };

  await tx.insert(clinicalPosting).values(
    toPost.map((enrollmentId) => ({
      rotationId,
      enrollmentId,
      areaId: rot.areaId,
      supervisorStaffId: rot.supervisorStaffId,
      startDate: start,
      endDate: end,
      shift: rot.shiftCode,
      hoursRequired: rot.hoursRequired,
      createdBy: userId,
    })),
  );
  await recordAudit(
    {
      userId,
      action: "clinical.posting.add",
      entityName: "clinical_rotation",
      entityId: rotationId,
      newValue: { enrollmentIds: toPost },
    },
    tx,
  );
  const overriddenPosted = overridden.filter((o) => toPost.includes(o.enrollmentId));
  if (overriddenPosted.length) {
    await recordAudit(
      {
        userId,
        action: "clinical.posting.health_override",
        entityName: "clinical_rotation",
        entityId: rotationId,
        newValue: { reason: options.healthOverride, students: overriddenPosted },
      },
      tx,
    );
    warnings.push(
      `${overriddenPosted.length} student${overriddenPosted.length === 1 ? "" : "s"} posted without full health clearance (override recorded).`,
    );
  }
  const shifts = await getShiftOptions(true);
  const emails = await queueRotationEmails(tx, {
    event: "posted",
    rotationId,
    students: toPost.map((id) => ({ studentId: inClass.get(id)!.studentId })),
    lastDay: end,
    shiftLabel: shifts.find((s) => s.code === rot.shiftCode)?.label ?? null,
    userId,
    todayIso: todayKolkataIso(),
  });
  return { posted: toPost.length, skipped, warnings, ...emails };
}

export type PostResult = { posted: number; skipped: string[]; warnings: string[] } & QueuedEmails;

const NO_EMAILS: QueuedEmails = { outboxIds: [], notice: null };

/** A posting's own dates for an email; without them the email uses the rotation's. */
function postingDates(p: { startDate: string | null; endDate: string | null }) {
  return p.startDate && p.endDate ? { start_date: indiaDate(p.startDate), end_date: indiaDate(p.endDate) } : {};
}

/**
 * The rotation's ward (it never changes). Read outside the transaction: a plain
 * read inside it would fix the snapshot before `lockArea` waits, and the seat
 * count would then miss postings another user has just committed.
 */
async function rotationAreaId(rotationId: number): Promise<number> {
  const rows = await db
    .select({ areaId: clinicalRotation.areaId })
    .from(clinicalRotation)
    .where(eq(clinicalRotation.rotationId, rotationId))
    .limit(1);
  if (!rows[0]) throw new ClinicalError("Rotation not found.");
  return rows[0].areaId;
}

export async function addStudentsToRotation(
  rotationId: number,
  enrollmentIds: number[],
  userId: number,
  options: { healthOverride?: string | null } = {},
): Promise<PostResult> {
  const areaId = await rotationAreaId(rotationId);
  return withTransaction(async (tx) => {
    await lockArea(tx, areaId);
    return postEnrollments(tx, rotationId, enrollmentIds, userId, {
      skipProblems: false,
      healthOverride: options.healthOverride ?? null,
    });
  });
}

/** Withdraws one active posting. The reason is optional and goes into the emails. */
export async function withdrawPosting(
  postingId: number,
  reason: string | null,
  userId: number,
): Promise<{ rotationId: number | null } & QueuedEmails> {
  const shifts = await getShiftOptions(true);
  return withTransaction(async (tx) => {
    const [posting] = await tx
      .select({
        status: clinicalPosting.status,
        rotationId: clinicalPosting.rotationId,
        studentId: enrollment.studentId,
        startDate: clinicalPosting.startDate,
        endDate: clinicalPosting.endDate,
        shift: clinicalPosting.shift,
      })
      .from(clinicalPosting)
      .innerJoin(enrollment, eq(enrollment.enrollmentId, clinicalPosting.enrollmentId))
      .where(eq(clinicalPosting.postingId, postingId))
      .for("update");
    if (!posting) throw new ClinicalError("Posting not found.");
    if (posting.status !== "active") throw new ClinicalError("Only an active posting can be withdrawn.");
    await tx
      .update(clinicalPosting)
      .set({ status: "withdrawn", updatedAt: utcNowSql() })
      .where(eq(clinicalPosting.postingId, postingId));
    await recordAudit(
      {
        userId,
        action: "clinical.posting.withdraw",
        entityName: "clinical_posting",
        entityId: postingId,
        oldValue: { status: "active" },
        newValue: { status: "withdrawn", reason: reason ?? "Withdrawn from rotation" },
      },
      tx,
    );
    const { rotationId } = posting;
    if (rotationId === null) return { rotationId, ...NO_EMAILS };
    const todayIso = todayKolkataIso();
    const emails = await queueRotationEmails(tx, {
      event: "withdrawn",
      rotationId,
      students: [posting],
      lastDay: posting.endDate ?? todayIso,
      shiftLabel: shifts.find((s) => s.code === posting.shift)?.label ?? null,
      variables: {
        ...postingDates(posting),
        reason: reason ?? "Not given",
      },
      userId,
      todayIso,
    });
    return { rotationId, ...emails };
  });
}

export type RosterRowDTO = {
  postingId: number;
  enrollmentId: number;
  studentId: number;
  name: string;
  admissionNo: string;
  rollNo: string | null;
  status: string;
  hoursRequired: number;
  hoursCompleted: number;
  daysMarked: number;
  daysPresent: number;
  pendingLogs: number;
  verifiedLogs: number;
  completion: CompletionCheck;
  /** C16c: why an active, unfinished posting's student is not (or will stop being) health-cleared; empty when fine or not checked. */
  healthIssues: string[];
};

export async function getRotationRoster(rotationId: number): Promise<RosterRowDTO[]> {
  const [rows, presentCodes] = await Promise.all([
    db
      .select({
        postingId: clinicalPosting.postingId,
        enrollmentId: clinicalPosting.enrollmentId,
        studentId: student.studentId,
        name: student.name,
        admissionNo: student.admissionNo,
        rollNo: rollNoShown,
        status: clinicalPosting.status,
        hoursRequired: clinicalPosting.hoursRequired,
        startDate: clinicalPosting.startDate,
        endDate: clinicalPosting.endDate,
      })
      .from(clinicalPosting)
      .innerJoin(enrollment, eq(enrollment.enrollmentId, clinicalPosting.enrollmentId))
      .innerJoin(student, eq(student.studentId, enrollment.studentId))
      .where(eq(clinicalPosting.rotationId, rotationId))
      .orderBy(
        sql`CASE WHEN ${clinicalPosting.status} IN ('active', 'completed') THEN 0 ELSE 1 END`,
        asc(rollNoShown),
        asc(student.name),
      ),
    getPresentCodes(),
  ]);
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.postingId);
  const [att, logs, checks] = await Promise.all([
    db
      .select({
        postingId: clinicalAttendance.postingId,
        status: clinicalAttendance.status,
        hours: clinicalAttendance.hours,
      })
      .from(clinicalAttendance)
      .where(inArray(clinicalAttendance.postingId, ids)),
    db
      .select({
        postingId: procedureLog.postingId,
        status: procedureLog.status,
        n: sql<number>`COUNT(*)`,
      })
      .from(procedureLog)
      .where(inArray(procedureLog.postingId, ids))
      .groupBy(procedureLog.postingId, procedureLog.status),
    completionChecks(db, ids),
  ]);
  const health = await rosterHealth(rows);
  return rows.map((r) => {
    const duty = summariseDuty(
      att.filter((a) => a.postingId === r.postingId),
      presentCodes,
    );
    const logCount = (status: string) =>
      Number(logs.find((l) => l.postingId === r.postingId && l.status === status)?.n ?? 0);
    return {
      ...r,
      hoursCompleted: duty.hours,
      daysMarked: duty.daysMarked,
      daysPresent: duty.daysPresent,
      pendingLogs: logCount("pending"),
      verifiedLogs: logCount("verified"),
      completion: checks.get(r.postingId) ?? {
        blocker: "Posting not found.",
        shortfalls: [],
        procedureNote: null,
        ready: false,
      },
      healthIssues: health.get(r.postingId) ?? [],
    };
  });
}

/** Clearance problems for the roster's active postings that have not ended (all share the rotation's dates). */
async function rosterHealth(
  rows: Array<{ postingId: number; studentId: number; status: string; startDate: string | null; endDate: string | null }>,
): Promise<Map<number, string[]>> {
  const out = new Map<number, string[]>();
  const today = todayKolkataIso();
  const live = rows
    .map((r) => ({ ...r, start: toIsoDatePart(r.startDate) ?? "", end: toIsoDatePart(r.endDate) ?? "" }))
    .filter((r) => r.status === "active" && r.start !== "" && r.end >= today);
  if (live.length === 0 || (await getClearanceMode()) === "off") return out;
  const { start, end } = live[0];
  const clearance = await clearanceForStudents(
    db,
    live.map((r) => r.studentId),
    clearanceAsOf(start, today),
    end,
  );
  if (!clearance) return out;
  for (const r of live) {
    const res = clearance.get(r.studentId);
    const lines = [...(res?.issues ?? []), ...(res?.warnings ?? [])];
    if (lines.length) out.set(r.postingId, lines);
  }
  return out;
}

export type CandidateDTO = ClassEnrollment & {
  clash: string | null;
  /** C16c clearance for this rotation's dates; null when not checked (mode off or migration 48 pending). */
  health: { cleared: boolean; issues: string[]; warnings: string[] } | null;
};

/** Class students not yet posted to the rotation, flagged when they have another posting on those dates. */
export async function listRotationCandidates(rotation: RotationDTO): Promise<CandidateDTO[]> {
  const cls = await loadClassEnrollments(db, rotation.batchId, rotation.sectionId);
  if (cls.length === 0) return [];
  const postings = await db
    .select({
      postingId: clinicalPosting.postingId,
      enrollmentId: clinicalPosting.enrollmentId,
      rotationId: clinicalPosting.rotationId,
      startDate: clinicalPosting.startDate,
      endDate: clinicalPosting.endDate,
      status: clinicalPosting.status,
      areaName: clinicalArea.name,
    })
    .from(clinicalPosting)
    .innerJoin(clinicalArea, eq(clinicalArea.areaId, clinicalPosting.areaId))
    .where(
      and(
        inArray(
          clinicalPosting.enrollmentId,
          cls.map((c) => c.enrollmentId),
        ),
        occupying(),
      ),
    );
  const open = cls.filter(
    (c) => !postings.some((p) => p.enrollmentId === c.enrollmentId && p.rotationId === rotation.rotationId),
  );
  const clearance =
    open.length && (await getClearanceMode()) !== "off"
      ? await clearanceForStudents(
          db,
          open.map((c) => c.studentId),
          clearanceAsOf(rotation.startDate, todayKolkataIso()),
          rotation.endDate,
        )
      : null;
  return open.map((c) => {
    const clash = findPostingClash(
      postings.filter((p) => p.enrollmentId === c.enrollmentId),
      rotation.startDate,
      rotation.endDate,
    );
    const h = clearance?.get(c.studentId);
    return {
      ...c,
      clash: clash ? `Posted to ${clash.areaName} on overlapping dates` : null,
      health: h ? { cleared: h.cleared, issues: h.issues, warnings: h.warnings } : null,
    };
  });
}

/** Seats still free in the rotation's area over its dates. */
export async function getAreaSeatsLeft(rotation: RotationDTO): Promise<number> {
  const spans = await db
    .select({ startDate: clinicalPosting.startDate, endDate: clinicalPosting.endDate })
    .from(clinicalPosting)
    .where(
      and(
        eq(clinicalPosting.areaId, rotation.areaId),
        occupying(),
        sql`${clinicalPosting.startDate} <= ${rotation.endDate}`,
        sql`${clinicalPosting.endDate} >= ${rotation.startDate}`,
      ),
    );
  return areaSeatsLeft(rotation.areaCapacity, spans, rotation.startDate, rotation.endDate);
}

// ---- Posting completion ------------------------------------------------------

type Exec = Tx | typeof db;

/** Exact duty hours per posting from attendance (`hours_completed` is stored rounded). */
async function dutyHoursByPosting(
  exec: Exec,
  postingIds: number[],
  presentCodes: ReadonlySet<string>,
): Promise<Map<number, number>> {
  const out = new Map<number, number>();
  if (postingIds.length === 0) return out;
  const att = await exec
    .select({
      postingId: clinicalAttendance.postingId,
      status: clinicalAttendance.status,
      hours: clinicalAttendance.hours,
    })
    .from(clinicalAttendance)
    .where(inArray(clinicalAttendance.postingId, postingIds));
  const byPosting = new Map<number, typeof att>();
  for (const a of att) {
    const list = byPosting.get(a.postingId) ?? [];
    list.push(a);
    byPosting.set(a.postingId, list);
  }
  for (const id of postingIds) out.set(id, summariseDuty(byPosting.get(id) ?? [], presentCodes).hours);
  return out;
}

export type AssessmentState = { hasEvaluation: boolean; awaitingMarks: number; returned: number };

/**
 * Evaluation and open case studies per posting (C16b). Empty until migration
 * 47 is applied, so sign-off and the pages keep working before it.
 */
export async function assessmentStateByPosting(exec: Exec, postingIds: number[]): Promise<Map<number, AssessmentState>> {
  const out = new Map<number, AssessmentState>();
  if (postingIds.length === 0) return out;
  try {
    const [evals, work] = await Promise.all([
      exec
        .select({ postingId: clinicalEvaluation.postingId })
        .from(clinicalEvaluation)
        .where(inArray(clinicalEvaluation.postingId, postingIds)),
      exec
        .select({ postingId: caseStudy.postingId, status: caseStudy.status, n: sql<number>`COUNT(*)` })
        .from(caseStudy)
        .where(and(inArray(caseStudy.postingId, postingIds), inArray(caseStudy.status, ["submitted", "returned"])))
        .groupBy(caseStudy.postingId, caseStudy.status),
    ]);
    const get = (id: number) => {
      const cur = out.get(id) ?? { hasEvaluation: false, awaitingMarks: 0, returned: 0 };
      out.set(id, cur);
      return cur;
    };
    for (const e of evals) get(e.postingId).hasEvaluation = true;
    for (const w of work) {
      if (w.status === "submitted") get(w.postingId).awaitingMarks = Number(w.n);
      else get(w.postingId).returned = Number(w.n);
    }
  } catch (e) {
    if (!isPendingMigration(e)) throw e;
  }
  return out;
}

async function getAssessmentSignOffRules(): Promise<{ requireEvaluation: boolean; requireMarkedWork: boolean }> {
  const [ev, work] = await Promise.all([
    getSetting<boolean>("clinical.completion_requires_evaluation", true),
    getSetting<boolean>("clinical.completion_requires_marked_case_studies", true),
  ]);
  return { requireEvaluation: ev !== false, requireMarkedWork: work !== false };
}

/**
 * Whether each posting can be signed off: its duty hours, the course's
 * procedure counts when it is the student's last posting for that course, and
 * (per settings) its clinical evaluation and no case study left open.
 */
async function completionChecks(exec: Exec, postingIds: number[]): Promise<Map<number, CompletionCheck>> {
  const out = new Map<number, CompletionCheck>();
  if (postingIds.length === 0) return out;
  const today = todayKolkataIso();
  const rows = await exec
    .select({
      postingId: clinicalPosting.postingId,
      studentId: enrollment.studentId,
      status: clinicalPosting.status,
      endDate: clinicalPosting.endDate,
      hoursRequired: clinicalPosting.hoursRequired,
      courseId: curriculumCourse.courseId,
      courseCode: course.code,
    })
    .from(clinicalPosting)
    .innerJoin(enrollment, eq(enrollment.enrollmentId, clinicalPosting.enrollmentId))
    .leftJoin(clinicalRotation, eq(clinicalRotation.rotationId, clinicalPosting.rotationId))
    .leftJoin(curriculumCourse, eq(curriculumCourse.ccId, clinicalRotation.ccId))
    .leftJoin(course, eq(course.courseId, curriculumCourse.courseId))
    .where(inArray(clinicalPosting.postingId, postingIds));
  if (rows.length === 0) return out;

  const [presentCodes, levels, signOff, assessment] = await Promise.all([
    getPresentCodes(),
    getProcedureLevels(),
    getAssessmentSignOffRules(),
    assessmentStateByPosting(exec, postingIds),
  ]);
  const hours = await dutyHoursByPosting(exec, postingIds, presentCodes);
  const counting = new Set(levels.filter((l) => l.countsTowardRequired).map((l) => l.code));

  const courseIds = [...new Set(rows.map((r) => r.courseId).filter((id): id is number => id != null))];
  const studentIds = [...new Set(rows.map((r) => r.studentId))];
  let siblings: Array<{
    postingId: number;
    studentId: number;
    courseId: number | null;
    endDate: string | null;
    status: string;
    areaName: string;
  }> = [];
  let procs: Array<{ procedureId: number; courseId: number; name: string; requiredCount: number }> = [];
  let logs: Array<{ studentId: number; procedureId: number; status: string; performanceLevel: string | null }> = [];
  if (courseIds.length > 0) {
    [siblings, procs, logs] = await Promise.all([
      exec
        .select({
          postingId: clinicalPosting.postingId,
          studentId: enrollment.studentId,
          courseId: curriculumCourse.courseId,
          endDate: clinicalPosting.endDate,
          status: clinicalPosting.status,
          areaName: clinicalArea.name,
        })
        .from(clinicalPosting)
        .innerJoin(enrollment, eq(enrollment.enrollmentId, clinicalPosting.enrollmentId))
        .innerJoin(clinicalArea, eq(clinicalArea.areaId, clinicalPosting.areaId))
        .innerJoin(clinicalRotation, eq(clinicalRotation.rotationId, clinicalPosting.rotationId))
        .innerJoin(curriculumCourse, eq(curriculumCourse.ccId, clinicalRotation.ccId))
        .where(
          and(
            inArray(enrollment.studentId, studentIds),
            inArray(curriculumCourse.courseId, courseIds),
            occupying(),
          ),
        ),
      exec
        .select({
          procedureId: procedureMaster.procedureId,
          courseId: procedureMaster.courseId,
          name: procedureMaster.name,
          requiredCount: procedureMaster.requiredCount,
        })
        .from(procedureMaster)
        .where(and(inArray(procedureMaster.courseId, courseIds), eq(procedureMaster.isActive, 1)))
        .orderBy(asc(procedureMaster.sortOrder), asc(procedureMaster.name)),
      exec
        .select({
          studentId: enrollment.studentId,
          procedureId: procedureLog.procedureId,
          status: procedureLog.status,
          performanceLevel: procedureLog.performanceLevel,
        })
        .from(procedureLog)
        .innerJoin(clinicalPosting, eq(clinicalPosting.postingId, procedureLog.postingId))
        .innerJoin(enrollment, eq(enrollment.enrollmentId, clinicalPosting.enrollmentId))
        .innerJoin(procedureMaster, eq(procedureMaster.procedureId, procedureLog.procedureId))
        .where(
          and(
            inArray(enrollment.studentId, studentIds),
            inArray(procedureMaster.courseId, courseIds),
            eq(procedureLog.status, "verified"),
          ),
        ),
    ]);
  }

  for (const r of rows) {
    const later = laterPostingForCourse(
      siblings.filter((s) => s.studentId === r.studentId),
      { postingId: r.postingId, courseId: r.courseId, endDate: r.endDate },
    );
    let procedures: Array<{ name: string; requiredCount: number; countedCount: number }> | null = null;
    if (r.courseId != null && !later) {
      const list = procs.filter((p) => p.courseId === r.courseId);
      const progress = computeProcedureProgress(
        list,
        logs.filter((l) => l.studentId === r.studentId),
        counting,
      );
      procedures = list.map((p, i) => ({
        name: p.name,
        requiredCount: p.requiredCount,
        countedCount: progress[i].countedCount,
      }));
    }
    out.set(
      r.postingId,
      postingCompletionCheck({
        status: r.status,
        endDate: r.endDate,
        hoursRequired: r.hoursRequired,
        hoursCompleted: hours.get(r.postingId) ?? 0,
        todayIso: today,
        procedures,
        deferredTo: later ? { areaName: later.areaName, endDate: later.endDate } : null,
        courseCode: r.courseCode,
        extraShortfalls: assessmentShortfalls({
          requireEvaluation: signOff.requireEvaluation,
          hasEvaluation: assessment.get(r.postingId)?.hasEvaluation ?? false,
          requireMarkedWork: signOff.requireMarkedWork,
          awaitingMarks: assessment.get(r.postingId)?.awaitingMarks ?? 0,
          returned: assessment.get(r.postingId)?.returned ?? 0,
        }),
      }),
    );
  }
  return out;
}

async function markCompleted(
  tx: Tx,
  postingId: number,
  check: CompletionCheck,
  override: string | null,
  userId: number,
): Promise<void> {
  const [res] = await tx
    .update(clinicalPosting)
    .set({ status: "completed", updatedAt: utcNowSql() })
    .where(and(eq(clinicalPosting.postingId, postingId), eq(clinicalPosting.status, "active")));
  if (res.affectedRows !== 1) throw new ClinicalError("This posting is no longer active.");
  await recordAudit(
    {
      userId,
      action: override ? "clinical.posting.complete_override" : "clinical.posting.complete",
      entityName: "clinical_posting",
      entityId: postingId,
      oldValue: { status: "active" },
      newValue: {
        status: "completed",
        shortfalls: check.shortfalls,
        overrideReason: override,
      },
    },
    tx,
  );
}

/**
 * Signs off one posting. With shortfalls it needs `override` (a reason); the
 * caller checks the override permission. Returns the posting's rotation.
 */
export async function completePosting(params: {
  postingId: number;
  userId: number;
  override: string | null;
}): Promise<number | null> {
  return withTransaction(async (tx) => {
    const cur = await tx
      .select({ rotationId: clinicalPosting.rotationId })
      .from(clinicalPosting)
      .where(eq(clinicalPosting.postingId, params.postingId))
      .for("update")
      .limit(1);
    if (!cur[0]) throw new ClinicalError("Posting not found.");
    const check = (await completionChecks(tx, [params.postingId])).get(params.postingId);
    if (!check) throw new ClinicalError("Posting not found.");
    if (check.blocker) throw new ClinicalError(check.blocker);
    if (check.shortfalls.length > 0 && !params.override) {
      throw new ClinicalError(`Not ready to complete — ${check.shortfalls.join("; ")}.`);
    }
    await markCompleted(tx, params.postingId, check, check.shortfalls.length > 0 ? params.override : null, params.userId);
    return cur[0].rotationId;
  });
}

/** Signs off every active posting in a rotation that meets its requirements. */
export async function completeReadyPostings(
  rotationId: number,
  userId: number,
): Promise<{ completed: number; notReady: number }> {
  return withTransaction(async (tx) => {
    const rows = await tx
      .select({ postingId: clinicalPosting.postingId })
      .from(clinicalPosting)
      .where(and(eq(clinicalPosting.rotationId, rotationId), eq(clinicalPosting.status, "active")))
      .for("update");
    const checks = await completionChecks(
      tx,
      rows.map((r) => r.postingId),
    );
    let completed = 0;
    for (const r of rows) {
      const check = checks.get(r.postingId);
      if (!check?.ready) continue;
      await markCompleted(tx, r.postingId, check, null, userId);
      completed++;
    }
    return { completed, notReady: rows.length - completed };
  });
}

/** Puts a signed-off posting back to active, e.g. to correct its attendance. */
export async function reopenPosting(params: {
  postingId: number;
  reason: string;
  userId: number;
}): Promise<number | null> {
  return withTransaction(async (tx) => {
    const cur = await tx
      .select({ status: clinicalPosting.status, rotationId: clinicalPosting.rotationId })
      .from(clinicalPosting)
      .where(eq(clinicalPosting.postingId, params.postingId))
      .for("update")
      .limit(1);
    if (!cur[0]) throw new ClinicalError("Posting not found.");
    if (cur[0].status !== "completed") throw new ClinicalError("Only a completed posting can be reopened.");
    await tx
      .update(clinicalPosting)
      .set({ status: "active", updatedAt: utcNowSql() })
      .where(eq(clinicalPosting.postingId, params.postingId));
    await recordAudit(
      {
        userId: params.userId,
        action: "clinical.posting.reopen",
        entityName: "clinical_posting",
        entityId: params.postingId,
        oldValue: { status: "completed" },
        newValue: { status: "active", reason: params.reason },
      },
      tx,
    );
    return cur[0].rotationId;
  });
}

/**
 * For C14 hall tickets: clinical hours shortages per enrollment, per course,
 * over active or completed postings that ended before `cutoffIso`. Enrollments
 * with no shortage are absent from the map.
 */
export async function getClinicalHoursShortages(
  enrollmentIds: number[],
  cutoffIso: string,
  minPercent: number,
): Promise<Map<number, ClinicalHoursShortage[]>> {
  const out = new Map<number, ClinicalHoursShortage[]>();
  if (enrollmentIds.length === 0) return out;
  const [rows, presentCodes] = await Promise.all([
    db
      .select({
        postingId: clinicalPosting.postingId,
        enrollmentId: clinicalPosting.enrollmentId,
        status: clinicalPosting.status,
        endDate: clinicalPosting.endDate,
        hoursRequired: clinicalPosting.hoursRequired,
        courseCode: course.code,
      })
      .from(clinicalPosting)
      .leftJoin(clinicalRotation, eq(clinicalRotation.rotationId, clinicalPosting.rotationId))
      .leftJoin(curriculumCourse, eq(curriculumCourse.ccId, clinicalRotation.ccId))
      .leftJoin(course, eq(course.courseId, curriculumCourse.courseId))
      .where(
        and(
          inArray(clinicalPosting.enrollmentId, enrollmentIds),
          occupying(),
          sql`${clinicalPosting.endDate} < ${cutoffIso}`,
        ),
      ),
    getPresentCodes(),
  ]);
  if (rows.length === 0) return out;
  const hours = await dutyHoursByPosting(
    db,
    rows.map((r) => r.postingId),
    presentCodes,
  );
  const byEnrollment = new Map<number, typeof rows>();
  for (const r of rows) {
    const list = byEnrollment.get(r.enrollmentId) ?? [];
    list.push(r);
    byEnrollment.set(r.enrollmentId, list);
  }
  for (const [enrollmentId, list] of byEnrollment) {
    const shortages = clinicalHoursShortages(
      list.map((p) => ({ ...p, hoursCompleted: hours.get(p.postingId) ?? 0 })),
      cutoffIso,
      minPercent,
    );
    if (shortages.length > 0) out.set(enrollmentId, shortages);
  }
  return out;
}

// ---- Duty attendance ---------------------------------------------------------

export type DutySheetRowDTO = {
  postingId: number;
  name: string;
  admissionNo: string;
  rollNo: string | null;
  status: string | null;
  hours: number | null;
  remarks: string | null;
};

/** Active postings of a rotation that cover a date (a reopened posting can keep older dates than its rotation). */
function onDutyOn(rotationId: number, dateIso: string) {
  return and(
    eq(clinicalPosting.rotationId, rotationId),
    eq(clinicalPosting.status, "active"),
    sql`${clinicalPosting.startDate} <= ${dateIso}`,
    sql`${clinicalPosting.endDate} >= ${dateIso}`,
  );
}

export async function getDutySheet(rotationId: number, dateIso: string): Promise<DutySheetRowDTO[]> {
  const rows = await db
    .select({
      postingId: clinicalPosting.postingId,
      name: student.name,
      admissionNo: student.admissionNo,
      rollNo: rollNoShown,
      status: clinicalAttendance.status,
      hours: clinicalAttendance.hours,
      remarks: clinicalAttendance.remarks,
    })
    .from(clinicalPosting)
    .innerJoin(enrollment, eq(enrollment.enrollmentId, clinicalPosting.enrollmentId))
    .innerJoin(student, eq(student.studentId, enrollment.studentId))
    .leftJoin(
      clinicalAttendance,
      and(
        eq(clinicalAttendance.postingId, clinicalPosting.postingId),
        eq(clinicalAttendance.dutyDate, dateIso),
      ),
    )
    .where(onDutyOn(rotationId, dateIso))
    .orderBy(asc(rollNoShown), asc(student.name));
  return rows.map((r) => ({ ...r, hours: r.hours == null ? null : Number(r.hours) }));
}

export async function saveDutyAttendance(params: {
  rotationId: number;
  dateIso: string;
  entries: Array<{ postingId: number; status: string; hours: number | null; remarks: string | null }>;
  markedByStaffId: number | null;
  userId: number;
}): Promise<number> {
  const rot = await db
    .select({
      status: clinicalRotation.status,
      startDate: clinicalRotation.startDate,
      endDate: clinicalRotation.endDate,
      hoursPerDay: clinicalRotation.hoursPerDay,
    })
    .from(clinicalRotation)
    .where(eq(clinicalRotation.rotationId, params.rotationId))
    .limit(1);
  if (!rot[0]) throw new ClinicalError("Rotation not found.");
  if (rot[0].status !== "active") throw new ClinicalError("Attendance cannot be marked for a cancelled rotation.");
  const dateErr = dutyDateError(
    params.dateIso,
    { startDate: rot[0].startDate, endDate: rot[0].endDate },
    todayKolkataIso(),
  );
  if (dateErr) throw new ClinicalError(dateErr);

  const statuses = await getDutyStatuses();
  const byCode = new Map(statuses.filter((s) => s.isActive).map((s) => [s.code, s]));
  const active = await db
    .select({ postingId: clinicalPosting.postingId })
    .from(clinicalPosting)
    .where(onDutyOn(params.rotationId, params.dateIso));
  const allowed = new Set(active.map((a) => a.postingId));
  const hoursPerDay = Number(rot[0].hoursPerDay) || 0;

  const values: Array<typeof clinicalAttendance.$inferInsert & { postingId: number; status: string; hours: string }> = [];
  for (const e of params.entries) {
    if (!allowed.has(e.postingId)) throw new ClinicalError("A student in the sheet is not posted to this rotation on that date.");
    const st = byCode.get(e.status);
    if (!st) throw new ClinicalError(`Unknown attendance status "${e.status}".`);
    values.push({
      postingId: e.postingId,
      dutyDate: params.dateIso,
      status: st.code,
      hours: dutyHoursFor(st, e.hours, hoursPerDay).toFixed(2),
      remarks: e.remarks,
      markedBy: params.markedByStaffId,
      markedAt: utcNowSql(),
    });
  }
  if (values.length === 0) return 0;

  const presentCodes = new Set(statuses.filter((s) => s.countsAsPresent).map((s) => s.code));
  await withTransaction(async (tx) => {
    // The rotation may have been moved or cancelled since the checks above; hold it until the duty is saved.
    const now = await tx
      .select({ status: clinicalRotation.status, startDate: clinicalRotation.startDate, endDate: clinicalRotation.endDate })
      .from(clinicalRotation)
      .where(eq(clinicalRotation.rotationId, params.rotationId))
      .for("share");
    if (now[0]?.status !== "active" || dutyDateError(params.dateIso, now[0], todayKolkataIso())) {
      throw new ClinicalError("The rotation was just changed. Reload the page and check its dates.");
    }
    await tx
      .insert(clinicalAttendance)
      .values(values)
      .onDuplicateKeyUpdate({
        set: {
          status: sql`VALUES(status)`,
          hours: sql`VALUES(hours)`,
          remarks: sql`VALUES(remarks)`,
          markedBy: sql`VALUES(marked_by)`,
          markedAt: sql`VALUES(marked_at)`,
          updatedAt: utcNowSql(),
        },
      });

    const ids = values.map((v) => v.postingId);
    const att = await tx
      .select({
        postingId: clinicalAttendance.postingId,
        status: clinicalAttendance.status,
        hours: clinicalAttendance.hours,
      })
      .from(clinicalAttendance)
      .where(inArray(clinicalAttendance.postingId, ids));
    for (const id of ids) {
      const done = summariseDuty(
        att.filter((a) => a.postingId === id),
        presentCodes,
      ).hours;
      await tx
        .update(clinicalPosting)
        .set({ hoursCompleted: Math.round(done), updatedAt: utcNowSql() })
        .where(eq(clinicalPosting.postingId, id));
    }

    await recordAudit(
      {
        userId: params.userId,
        action: "clinical.attendance.save",
        entityName: "clinical_rotation",
        entityId: params.rotationId,
        newValue: {
          date: params.dateIso,
          entries: values.map((v) => ({ postingId: v.postingId, status: v.status, hours: v.hours })),
        },
      },
      tx,
    );
  });
  return values.length;
}

// ---- Procedure log book ------------------------------------------------------

export type LogEntryDTO = {
  logId: number;
  postingId: number;
  procedureId: number;
  procedureName: string;
  courseCode: string;
  performedOn: string | null;
  performanceLevel: string | null;
  patientRef: string | null;
  remarks: string | null;
  status: string;
  reviewRemark: string | null;
  verifiedByName: string | null;
  verifiedAt: string | null;
  areaName: string;
  hospitalName: string;
  createdAt: string;
};

function logSelect() {
  return db
    .select({
      logId: procedureLog.logId,
      postingId: procedureLog.postingId,
      procedureId: procedureLog.procedureId,
      procedureName: procedureMaster.name,
      courseCode: course.code,
      performedOn: procedureLog.performedOn,
      performanceLevel: procedureLog.performanceLevel,
      patientRef: procedureLog.patientRef,
      remarks: procedureLog.remarks,
      status: procedureLog.status,
      reviewRemark: procedureLog.reviewRemark,
      verifiedByName: staff.name,
      verifiedAt: procedureLog.verifiedAt,
      areaName: clinicalArea.name,
      hospitalName: hospital.name,
      createdAt: procedureLog.createdAt,
    })
    .from(procedureLog)
    .innerJoin(procedureMaster, eq(procedureMaster.procedureId, procedureLog.procedureId))
    .innerJoin(course, eq(course.courseId, procedureMaster.courseId))
    .innerJoin(clinicalPosting, eq(clinicalPosting.postingId, procedureLog.postingId))
    .innerJoin(clinicalArea, eq(clinicalArea.areaId, clinicalPosting.areaId))
    .innerJoin(hospital, eq(hospital.hospitalId, clinicalArea.hospitalId))
    .leftJoin(staff, eq(staff.staffId, procedureLog.verifiedBy));
}

export type StudentPostingDTO = {
  postingId: number;
  rotationId: number | null;
  enrollmentId: number;
  yearNo: number;
  areaName: string;
  hospitalName: string;
  supervisorName: string | null;
  courseCode: string | null;
  courseTitle: string | null;
  startDate: string | null;
  endDate: string | null;
  shift: string | null;
  status: string;
  hoursRequired: number;
  hoursCompleted: number;
  daysMarked: number;
  daysPresent: number;
  phase: RotationPhase;
};

export type StudentLogbookDTO = {
  studentId: number;
  studentName: string;
  studentNo: string;
  programmeId: number | null;
  postings: StudentPostingDTO[];
  currentPosting: StudentPostingDTO | null;
  logs: LogEntryDTO[];
  procedures: ProcedureDTO[];
  progress: ProcedureProgressRow[];
  levels: LevelOptionDTO[];
  totals: { hoursRequired: number; hoursCompleted: number };
};

/** The student's postings, duty hours, log entries and progress against required counts. */
export async function getStudentLogbook(studentId: number): Promise<StudentLogbookDTO | null> {
  const st = await db
    .select({ studentId: student.studentId, name: student.name, studentNo })
    .from(student)
    .where(eq(student.studentId, studentId))
    .limit(1);
  if (!st[0]) return null;

  const enr = await db
    .select({ programmeId: batch.programmeId })
    .from(enrollment)
    .innerJoin(batch, eq(batch.batchId, enrollment.batchId))
    .where(eq(enrollment.studentId, studentId))
    .orderBy(
      sql`CASE WHEN ${enrollment.status} = 'active' THEN 0 ELSE 1 END`,
      desc(enrollment.yearNo),
    )
    .limit(1);
  const programmeId = enr[0]?.programmeId ?? null;

  const today = todayKolkataIso();
  const [postingRows, presentCodes, levels, procedures] = await Promise.all([
    db
      .select({
        postingId: clinicalPosting.postingId,
        rotationId: clinicalPosting.rotationId,
        enrollmentId: clinicalPosting.enrollmentId,
        yearNo: enrollment.yearNo,
        areaName: clinicalArea.name,
        hospitalName: hospital.name,
        supervisorName: staff.name,
        courseCode: course.code,
        courseTitle: course.title,
        startDate: clinicalPosting.startDate,
        endDate: clinicalPosting.endDate,
        shift: clinicalPosting.shift,
        status: clinicalPosting.status,
        hoursRequired: clinicalPosting.hoursRequired,
      })
      .from(clinicalPosting)
      .innerJoin(enrollment, eq(enrollment.enrollmentId, clinicalPosting.enrollmentId))
      .innerJoin(clinicalArea, eq(clinicalArea.areaId, clinicalPosting.areaId))
      .innerJoin(hospital, eq(hospital.hospitalId, clinicalArea.hospitalId))
      .leftJoin(clinicalRotation, eq(clinicalRotation.rotationId, clinicalPosting.rotationId))
      .leftJoin(curriculumCourse, eq(curriculumCourse.ccId, clinicalRotation.ccId))
      .leftJoin(course, eq(course.courseId, curriculumCourse.courseId))
      .leftJoin(staff, eq(staff.staffId, clinicalPosting.supervisorStaffId))
      .where(eq(enrollment.studentId, studentId))
      .orderBy(desc(clinicalPosting.startDate)),
    getPresentCodes(),
    getProcedureLevels(),
    programmeId ? listProcedures({ programmeId }) : Promise.resolve([] as ProcedureDTO[]),
  ]);

  const postingIds = postingRows.map((p) => p.postingId);
  const [att, logs] = await Promise.all([
    postingIds.length
      ? db
          .select({
            postingId: clinicalAttendance.postingId,
            status: clinicalAttendance.status,
            hours: clinicalAttendance.hours,
          })
          .from(clinicalAttendance)
          .where(inArray(clinicalAttendance.postingId, postingIds))
      : Promise.resolve([]),
    postingIds.length
      ? logSelect()
          .where(inArray(procedureLog.postingId, postingIds))
          .orderBy(desc(procedureLog.performedOn), desc(procedureLog.logId))
      : Promise.resolve([]),
  ]);

  const postings: StudentPostingDTO[] = postingRows.map((p) => {
    const duty = summariseDuty(
      att.filter((a) => a.postingId === p.postingId),
      presentCodes,
    );
    const startDate = toIsoDatePart(p.startDate);
    const endDate = toIsoDatePart(p.endDate);
    return {
      ...p,
      startDate,
      endDate,
      hoursCompleted: duty.hours,
      daysMarked: duty.daysMarked,
      daysPresent: duty.daysPresent,
      phase:
        p.status === "completed"
          ? "completed"
          : p.status !== "active"
            ? "cancelled"
            : rotationPhase({ status: "active", startDate: startDate ?? today, endDate: endDate ?? today }, today),
    };
  });

  const counting = new Set(levels.filter((l) => l.countsTowardRequired).map((l) => l.code));
  const logDTOs: LogEntryDTO[] = logs.map((l) => ({
    ...l,
    performedOn: toIsoDatePart(l.performedOn),
  }));
  const active = postings.filter((p) => p.status === "active");
  const held = postings.filter((p) => isOccupyingPosting(p.status));
  return {
    studentId: st[0].studentId,
    studentName: st[0].name,
    studentNo: st[0].studentNo,
    programmeId,
    postings,
    currentPosting: active.find((p) => p.phase === "ongoing") ?? null,
    logs: logDTOs,
    procedures,
    progress: computeProcedureProgress(procedures, logDTOs, counting),
    levels,
    totals: {
      hoursRequired: held.reduce((s, p) => s + p.hoursRequired, 0),
      hoursCompleted: roundClinicalHours(postings.reduce((s, p) => s + p.hoursCompleted, 0)),
    },
  };
}

/** Postings a student may log a procedure against: active and already started. */
export function loggablePostings(book: StudentLogbookDTO): StudentPostingDTO[] {
  return book.postings.filter((p) => p.status === "active" && p.phase !== "upcoming");
}

export async function addLogEntry(params: {
  studentId: number;
  userId: number;
  postingId: number;
  procedureId: number;
  performedOn: string;
  performanceLevel: string;
  patientRef: string | null;
  remarks: string | null;
}): Promise<number> {
  const posting = await db
    .select({
      status: clinicalPosting.status,
      startDate: clinicalPosting.startDate,
      endDate: clinicalPosting.endDate,
      studentId: enrollment.studentId,
      programmeId: batch.programmeId,
    })
    .from(clinicalPosting)
    .innerJoin(enrollment, eq(enrollment.enrollmentId, clinicalPosting.enrollmentId))
    .innerJoin(batch, eq(batch.batchId, enrollment.batchId))
    .where(eq(clinicalPosting.postingId, params.postingId))
    .limit(1);
  const p = posting[0];
  if (!p || p.studentId !== params.studentId) throw new ClinicalError("Choose one of your postings.");
  if (p.status !== "active") throw new ClinicalError("This posting is no longer active.");
  const dateErr = logDateError(params.performedOn, p, todayKolkataIso());
  if (dateErr) throw new ClinicalError(dateErr);
  const refErr = patientRefError(params.patientRef);
  if (refErr) throw new ClinicalError(refErr);

  const [procedures, levels] = await Promise.all([
    listProcedures({ programmeId: p.programmeId }),
    getProcedureLevels(),
  ]);
  if (!procedures.some((x) => x.procedureId === params.procedureId)) {
    throw new ClinicalError("Choose a procedure from your programme's list.");
  }
  if (!levels.some((l) => l.isActive && l.code === params.performanceLevel)) {
    throw new ClinicalError("Choose how you took part in the procedure.");
  }

  return withTransaction(async (tx) => {
    const [res] = await tx.insert(procedureLog).values({
      postingId: params.postingId,
      procedureId: params.procedureId,
      performedOn: params.performedOn,
      performanceLevel: params.performanceLevel,
      patientRef: params.patientRef,
      remarks: params.remarks,
      status: "pending",
      loggedBy: params.userId,
    });
    const logId = Number(res.insertId);
    await recordAudit(
      {
        userId: params.userId,
        action: "clinical.logbook.add",
        entityName: "procedure_log",
        entityId: logId,
        newValue: {
          postingId: params.postingId,
          procedureId: params.procedureId,
          performedOn: params.performedOn,
          performanceLevel: params.performanceLevel,
        },
      },
      tx,
    );
    return logId;
  });
}

/** A student withdraws their own entry while it is still awaiting verification. */
export async function withdrawLogEntry(params: {
  studentId: number;
  userId: number;
  logId: number;
}): Promise<void> {
  const rows = await db
    .select({ status: procedureLog.status, studentId: enrollment.studentId })
    .from(procedureLog)
    .innerJoin(clinicalPosting, eq(clinicalPosting.postingId, procedureLog.postingId))
    .innerJoin(enrollment, eq(enrollment.enrollmentId, clinicalPosting.enrollmentId))
    .where(eq(procedureLog.logId, params.logId))
    .limit(1);
  if (!rows[0] || rows[0].studentId !== params.studentId) throw new ClinicalError("Entry not found.");
  if (!canReviewLog(rows[0].status)) {
    throw new ClinicalError("Only entries awaiting verification can be withdrawn.");
  }
  await withTransaction(async (tx) => {
    await tx
      .update(procedureLog)
      .set({ status: "cancelled", updatedAt: utcNowSql() })
      .where(and(eq(procedureLog.logId, params.logId), eq(procedureLog.status, "pending")));
    await recordAudit(
      {
        userId: params.userId,
        action: "clinical.logbook.withdraw",
        entityName: "procedure_log",
        entityId: params.logId,
        oldValue: { status: "pending" },
        newValue: { status: "cancelled" },
      },
      tx,
    );
  });
}

export type ReviewQueueItemDTO = LogEntryDTO & {
  studentId: number;
  studentName: string;
  studentNo: string;
  rotationId: number | null;
  supervisorStaffId: number | null;
};

/** Log entries awaiting verification; limited to one supervisor's postings unless `supervisorStaffId` is null. */
export async function listReviewQueue(params: {
  supervisorStaffId: number | null;
  /** Also the entries of these departments' students (a department head's). */
  deptIds?: readonly number[];
  status?: "pending" | "verified" | "rejected";
}): Promise<ReviewQueueItemDTO[]> {
  const supervisorExpr = sql<number | null>`COALESCE(${clinicalRotation.supervisorStaffId}, ${clinicalPosting.supervisorStaffId})`;
  const conds = [eq(procedureLog.status, params.status ?? "pending")];
  const reach = reachCondition(supervisorExpr, postingDeptExpr, params.supervisorStaffId, params.deptIds);
  if (reach) conds.push(reach);
  const rows = await db
    .select({
      logId: procedureLog.logId,
      postingId: procedureLog.postingId,
      procedureId: procedureLog.procedureId,
      procedureName: procedureMaster.name,
      courseCode: course.code,
      performedOn: procedureLog.performedOn,
      performanceLevel: procedureLog.performanceLevel,
      patientRef: procedureLog.patientRef,
      remarks: procedureLog.remarks,
      status: procedureLog.status,
      reviewRemark: procedureLog.reviewRemark,
      verifiedByName: staff.name,
      verifiedAt: procedureLog.verifiedAt,
      areaName: clinicalArea.name,
      hospitalName: hospital.name,
      createdAt: procedureLog.createdAt,
      studentId: student.studentId,
      studentName: student.name,
      studentNo,
      rotationId: clinicalPosting.rotationId,
      supervisorStaffId: supervisorExpr,
    })
    .from(procedureLog)
    .innerJoin(procedureMaster, eq(procedureMaster.procedureId, procedureLog.procedureId))
    .innerJoin(course, eq(course.courseId, procedureMaster.courseId))
    .innerJoin(clinicalPosting, eq(clinicalPosting.postingId, procedureLog.postingId))
    .leftJoin(clinicalRotation, eq(clinicalRotation.rotationId, clinicalPosting.rotationId))
    .innerJoin(clinicalArea, eq(clinicalArea.areaId, clinicalPosting.areaId))
    .innerJoin(hospital, eq(hospital.hospitalId, clinicalArea.hospitalId))
    .innerJoin(enrollment, eq(enrollment.enrollmentId, clinicalPosting.enrollmentId))
    .innerJoin(student, eq(student.studentId, enrollment.studentId))
    .leftJoin(staff, eq(staff.staffId, procedureLog.verifiedBy))
    .where(and(...conds))
    .orderBy(
      params.status && params.status !== "pending" ? desc(procedureLog.verifiedAt) : asc(procedureLog.performedOn),
      asc(procedureLog.logId),
    )
    .limit(300);
  return rows.map((r) => ({
    ...r,
    performedOn: toIsoDatePart(r.performedOn),
    supervisorStaffId: r.supervisorStaffId == null ? null : Number(r.supervisorStaffId),
  }));
}

/** A posting's rotation and its supervisor (rotation supervisor first). */
export async function getPostingSupervisor(
  postingId: number,
): Promise<{
  rotationId: number | null;
  supervisorStaffId: number | null;
  coordinatorStaffId: number | null;
  /** The rotation's batch's programme's department. */
  deptId: number | null;
} | null> {
  const rows = await db
    .select({
      coordinatorStaffId: batch.coordinatorStaffId,
      deptId: programme.deptId,
      rotationId: clinicalPosting.rotationId,
      rotSup: clinicalRotation.supervisorStaffId,
      postSup: clinicalPosting.supervisorStaffId,
    })
    .from(clinicalPosting)
    .leftJoin(clinicalRotation, eq(clinicalRotation.rotationId, clinicalPosting.rotationId))
    .leftJoin(batch, eq(batch.batchId, clinicalRotation.batchId))
    .leftJoin(programme, eq(programme.programmeId, batch.programmeId))
    .where(eq(clinicalPosting.postingId, postingId))
    .limit(1);
  if (!rows[0]) return null;
  return {
    rotationId: rows[0].rotationId,
    supervisorStaffId: rows[0].rotSup ?? rows[0].postSup ?? null,
    coordinatorStaffId: rows[0].coordinatorStaffId,
    deptId: rows[0].deptId,
  };
}

/** Supervisor responsible for a log entry's posting (rotation supervisor first). */
export async function getLogSupervisor(
  logId: number,
): Promise<{ status: string; supervisorStaffId: number | null; deptId: number | null } | null> {
  const rows = await db
    .select({
      status: procedureLog.status,
      rotSup: clinicalRotation.supervisorStaffId,
      postSup: clinicalPosting.supervisorStaffId,
      deptId: postingDeptExpr,
    })
    .from(procedureLog)
    .innerJoin(clinicalPosting, eq(clinicalPosting.postingId, procedureLog.postingId))
    .leftJoin(clinicalRotation, eq(clinicalRotation.rotationId, clinicalPosting.rotationId))
    .where(eq(procedureLog.logId, logId))
    .limit(1);
  if (!rows[0]) return null;
  return {
    status: rows[0].status,
    supervisorStaffId: rows[0].rotSup ?? rows[0].postSup ?? null,
    deptId: rows[0].deptId == null ? null : Number(rows[0].deptId),
  };
}

export async function reviewLogEntry(params: {
  logId: number;
  decision: "verified" | "rejected";
  remark: string | null;
  reviewerStaffId: number | null;
  userId: number;
}): Promise<void> {
  if (params.decision === "rejected" && !params.remark) {
    throw new ClinicalError("Give a reason when rejecting an entry.");
  }
  await withTransaction(async (tx) => {
    const now = utcNowSql();
    const [res] = await tx
      .update(procedureLog)
      .set({
        status: params.decision,
        verifiedBy: params.reviewerStaffId,
        verifiedAt: now,
        reviewRemark: params.remark,
        updatedAt: now,
      })
      .where(and(eq(procedureLog.logId, params.logId), eq(procedureLog.status, "pending")));
    if (res.affectedRows !== 1) throw new ClinicalError("This entry has already been reviewed or withdrawn.");
    await recordAudit(
      {
        userId: params.userId,
        action: params.decision === "verified" ? "clinical.logbook.verify" : "clinical.logbook.reject",
        entityName: "procedure_log",
        entityId: params.logId,
        oldValue: { status: "pending" },
        newValue: { status: params.decision, remark: params.remark },
      },
      tx,
    );
  });
}

export async function countPendingLogEntries(
  supervisorStaffId?: number | null,
  deptIds?: readonly number[],
): Promise<number> {
  const conds = [eq(procedureLog.status, "pending")];
  const reach = reachCondition(
    sql`COALESCE(${clinicalRotation.supervisorStaffId}, ${clinicalPosting.supervisorStaffId})`,
    postingDeptExpr,
    supervisorStaffId,
    deptIds,
  );
  if (reach) conds.push(reach);
  const rows = await db
    .select({ n: sql<number>`COUNT(*)` })
    .from(procedureLog)
    .innerJoin(clinicalPosting, eq(clinicalPosting.postingId, procedureLog.postingId))
    .leftJoin(clinicalRotation, eq(clinicalRotation.rotationId, clinicalPosting.rotationId))
    .where(and(...conds));
  return Number(rows[0]?.n ?? 0);
}

/** Students with an active posting — for the staff log-book picker. */
export async function listStudentsWithPostings(filters?: { batchId?: number | null }) {
  const conds = [ne(clinicalPosting.status, "cancelled")];
  if (filters?.batchId) conds.push(eq(enrollment.batchId, filters.batchId));
  return db
    .selectDistinct({
      studentId: student.studentId,
      name: student.name,
      admissionNo: student.admissionNo,
      studentNo,
      batchName: batch.name,
    })
    .from(clinicalPosting)
    .innerJoin(enrollment, eq(enrollment.enrollmentId, clinicalPosting.enrollmentId))
    .innerJoin(student, eq(student.studentId, enrollment.studentId))
    .innerJoin(batch, eq(batch.batchId, enrollment.batchId))
    .where(and(...conds))
    .orderBy(asc(batch.name), asc(student.name))
    .limit(1000);
}

// ---- Hours (C9) integration --------------------------------------------------

/**
 * Clinical duty hours per (enrollment, curriculum course) from postings whose
 * rotation names a course: `hours` done, `held` with the days the student missed. Hours count even if the posting was later withdrawn
 * or the rotation cancelled — the duty was done.
 */
export async function getClinicalHoursForEnrollments(
  enrollmentIds: number[],
): Promise<Array<{ enrollmentId: number; ccId: number; hours: number; held: number }>> {
  if (enrollmentIds.length === 0) return [];
  const [rows, presentCodes] = await Promise.all([
    db
      .select({
        enrollmentId: clinicalPosting.enrollmentId,
        ccId: clinicalRotation.ccId,
        status: clinicalAttendance.status,
        hours: clinicalAttendance.hours,
        perDay: clinicalRotation.hoursPerDay,
      })
      .from(clinicalAttendance)
      .innerJoin(clinicalPosting, eq(clinicalPosting.postingId, clinicalAttendance.postingId))
      .innerJoin(clinicalRotation, eq(clinicalRotation.rotationId, clinicalPosting.rotationId))
      .where(
        and(
          inArray(clinicalPosting.enrollmentId, enrollmentIds),
          sql`${clinicalRotation.ccId} IS NOT NULL`,
        ),
      ),
    getPresentCodes(),
  ]);
  const totals = new Map<string, { enrollmentId: number; ccId: number; hours: number; held: number }>();
  for (const r of rows) {
    if (r.ccId == null) continue;
    const key = `${r.enrollmentId}:${r.ccId}`;
    const t = totals.get(key) ?? { enrollmentId: r.enrollmentId, ccId: r.ccId, hours: 0, held: 0 };
    const present = presentCodes.has(r.status) ? Number(r.hours) || 0 : null;
    t.hours = roundClinicalHours(t.hours + (present ?? 0));
    // A day missed is saved with 0 hours; it was as long as a day of the rotation.
    t.held = roundClinicalHours(t.held + (present ?? (Number(r.perDay) || 0)));
    totals.set(key, t);
  }
  return [...totals.values()];
}

/** The first day of hospital duty marked for any of these enrollments, by subject. */
export async function listFirstDutyDays(enrollmentIds: number[]) {
  if (enrollmentIds.length === 0) return [];
  const rows = await db
    .select({ ccId: clinicalRotation.ccId, date: sql<string>`date_format(min(${clinicalAttendance.dutyDate}), '%Y-%m-%d')` })
    .from(clinicalAttendance)
    .innerJoin(clinicalPosting, eq(clinicalPosting.postingId, clinicalAttendance.postingId))
    .innerJoin(clinicalRotation, eq(clinicalRotation.rotationId, clinicalPosting.rotationId))
    .where(and(inArray(clinicalPosting.enrollmentId, enrollmentIds), sql`${clinicalRotation.ccId} IS NOT NULL`))
    .groupBy(clinicalRotation.ccId);
  return rows.map((x) => ({ ccId: x.ccId!, date: x.date }));
}

/** The days of hospital duty these enrollments missed, counted in `held` above. */
export async function listMissedDuty(enrollmentIds: number[]) {
  if (enrollmentIds.length === 0) return [];
  const [rows, statuses, presentCodes] = await Promise.all([
    db
      .select({
        enrollmentId: clinicalPosting.enrollmentId,
        ccId: clinicalRotation.ccId,
        date: clinicalAttendance.dutyDate,
        status: clinicalAttendance.status,
        hours: clinicalRotation.hoursPerDay,
        area: clinicalArea.name,
        hospital: hospital.name,
      })
      .from(clinicalAttendance)
      .innerJoin(clinicalPosting, eq(clinicalPosting.postingId, clinicalAttendance.postingId))
      .innerJoin(clinicalRotation, eq(clinicalRotation.rotationId, clinicalPosting.rotationId))
      .innerJoin(clinicalArea, eq(clinicalArea.areaId, clinicalRotation.areaId))
      .innerJoin(hospital, eq(hospital.hospitalId, clinicalArea.hospitalId))
      .where(and(inArray(clinicalPosting.enrollmentId, enrollmentIds), sql`${clinicalRotation.ccId} IS NOT NULL`)),
    getDutyStatuses(),
    getPresentCodes(),
  ]);
  return rows
    .filter((r) => !presentCodes.has(r.status))
    .map((r) => ({
      enrollmentId: r.enrollmentId,
      ccId: r.ccId!,
      date: toIsoDatePart(r.date) ?? "",
      status: statuses.find((s) => s.code === r.status)?.label ?? r.status,
      hours: Number(r.hours) || 0,
      place: `${r.area}, ${r.hospital}`,
    }));
}

/**
 * Per-area rows for the docbook's final-year "Clinical areas & internship"
 * section: required hours from active postings, obtained from duty attendance.
 * Empty when the student has no postings (C9 then shows its placeholder).
 */
export async function getClinicalAreaRowsForStudent(studentId: number): Promise<ClinicalPlaceholderRow[]> {
  const [postings, presentCodes] = await Promise.all([
    db
      .select({
        postingId: clinicalPosting.postingId,
        areaId: clinicalPosting.areaId,
        areaName: clinicalArea.name,
        specialty: clinicalArea.specialty,
        hospitalName: hospital.name,
        status: clinicalPosting.status,
        hoursRequired: clinicalPosting.hoursRequired,
      })
      .from(clinicalPosting)
      .innerJoin(enrollment, eq(enrollment.enrollmentId, clinicalPosting.enrollmentId))
      .innerJoin(clinicalArea, eq(clinicalArea.areaId, clinicalPosting.areaId))
      .innerJoin(hospital, eq(hospital.hospitalId, clinicalArea.hospitalId))
      .where(eq(enrollment.studentId, studentId)),
    getPresentCodes(),
  ]);
  if (postings.length === 0) return [];
  const att = await db
    .select({
      postingId: clinicalAttendance.postingId,
      status: clinicalAttendance.status,
      hours: clinicalAttendance.hours,
    })
    .from(clinicalAttendance)
    .where(
      inArray(
        clinicalAttendance.postingId,
        postings.map((p) => p.postingId),
      ),
    );

  const byArea = new Map<number, ClinicalPlaceholderRow>();
  for (const p of postings) {
    const obtained = summariseDuty(
      att.filter((a) => a.postingId === p.postingId),
      presentCodes,
    ).hours;
    const required = isOccupyingPosting(p.status) ? p.hoursRequired : 0;
    if (required === 0 && obtained === 0) continue;
    const row = byArea.get(p.areaId) ?? {
      areaName: p.specialty ? `${p.areaName} (${p.specialty})` : p.areaName,
      hospitalName: p.hospitalName,
      recommendedHours: 0,
      obtainedHours: 0,
      shortfallHours: 0,
      isPlaceholder: false,
      note: null,
    };
    row.recommendedHours = roundClinicalHours(row.recommendedHours + required);
    row.obtainedHours = roundClinicalHours(row.obtainedHours + obtained);
    row.shortfallHours = roundClinicalHours(Math.max(0, row.recommendedHours - row.obtainedHours));
    byArea.set(p.areaId, row);
  }
  return [...byArea.values()].sort((a, b) =>
    `${a.hospitalName} ${a.areaName}`.localeCompare(`${b.hospitalName} ${b.areaName}`),
  );
}

/** The student's ongoing posting today (for the student dashboard). */
export async function getTodaysPostingForStudent(studentId: number) {
  const today = todayKolkataIso();
  const rows = await db
    .select({
      postingId: clinicalPosting.postingId,
      areaName: clinicalArea.name,
      hospitalName: hospital.name,
      shift: clinicalPosting.shift,
      supervisorName: staff.name,
      endDate: clinicalPosting.endDate,
    })
    .from(clinicalPosting)
    .innerJoin(enrollment, eq(enrollment.enrollmentId, clinicalPosting.enrollmentId))
    .innerJoin(clinicalArea, eq(clinicalArea.areaId, clinicalPosting.areaId))
    .innerJoin(hospital, eq(hospital.hospitalId, clinicalArea.hospitalId))
    .leftJoin(staff, eq(staff.staffId, clinicalPosting.supervisorStaffId))
    .where(
      and(
        eq(enrollment.studentId, studentId),
        eq(clinicalPosting.status, "active"),
        sql`${clinicalPosting.startDate} <= ${today}`,
        sql`${clinicalPosting.endDate} >= ${today}`,
      ),
    )
    .limit(1);
  return rows[0] ? { ...rows[0], endDate: toIsoDatePart(rows[0].endDate) } : null;
}
