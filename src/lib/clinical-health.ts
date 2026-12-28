/**
 * C16c health and vaccination clearance for clinical postings.
 *
 * Reads `student_health` (owned by the Students chunk; written here only
 * through `addStudentHealthRecord` / `setStudentHealthActive` in
 * `lib/students.ts`) against the requirements on the `checkup_type` master.
 * Posting (`lib/clinical.ts`) calls `clearanceForStudents` before students are
 * posted. Until migration 48 is applied the record reads fail with a missing
 * column; clearance then reports `null` ("not checked") so posting keeps
 * working.
 */

import { and, asc, eq, gte, inArray } from "drizzle-orm";

import { db, type Tx } from "@/db";
import {
  batch,
  clinicalArea,
  clinicalPosting,
  enrollment,
  hospital,
  programme,
  section,
  student,
  studentHealth,
  userAccount,
} from "@/db/schema";
import {
  clearanceAsOf,
  evaluateClearance,
  healthRecordError,
  requirementFromMaster,
  toClearanceMode,
  type ClearanceMode,
  type ClearanceResult,
  type HealthRecordLite,
  type HealthRequirement,
} from "@/lib/clinical-health-rules";
import { toIsoDatePart } from "@/lib/clinical-rules";
import { addDaysIso } from "@/lib/clinical-training-rules";
import { isPendingMigration } from "@/lib/db-errors";
import { todayKolkataIso } from "@/lib/leave-rules";
import { getMaster } from "@/lib/masters";
import { studentNo } from "@/lib/roll-no";
import { getSetting } from "@/lib/settings";
import { addStudentHealthRecord, setStudentHealthActive } from "@/lib/students";

type Exec = Tx | typeof db;

/** A rule broken while recording clearance; the message is safe to show. */
export class HealthClearanceError extends Error {}

/** Days ahead the clearance board looks for expiring records when a student has no posting coming up. */
export const EXPIRY_HORIZON_DAYS = 30;

// ---- Configuration ----------------------------------------------------------------

export async function getHealthRequirements(): Promise<HealthRequirement[]> {
  const values = await getMaster("checkup_type");
  return values.map(requirementFromMaster).filter((r): r is HealthRequirement => r !== null);
}

export async function getClearanceMode(): Promise<ClearanceMode> {
  return toClearanceMode(await getSetting<string>("clinical.health_clearance_mode", "block"));
}

// ---- Reads ---------------------------------------------------------------------------

/** Active health records per student, oldest first; null until migration 48 is applied. */
async function loadRecords(
  exec: Exec,
  studentIds: readonly number[],
): Promise<Map<number, HealthRecordLite[]> | null> {
  const out = new Map<number, HealthRecordLite[]>();
  if (studentIds.length === 0) return out;
  try {
    const rows = await exec
      .select({
        studentId: studentHealth.studentId,
        checkupTypeId: studentHealth.checkupTypeId,
        checkupDate: studentHealth.checkupDate,
        outcome: studentHealth.outcome,
        validUntil: studentHealth.validUntil,
      })
      .from(studentHealth)
      .where(and(inArray(studentHealth.studentId, [...new Set(studentIds)]), eq(studentHealth.isActive, 1)))
      .orderBy(asc(studentHealth.checkupDate), asc(studentHealth.healthId));
    for (const r of rows) {
      const list = out.get(r.studentId) ?? [];
      list.push({
        checkupTypeId: r.checkupTypeId,
        checkupDate: toIsoDatePart(r.checkupDate),
        outcome: r.outcome,
        validUntil: toIsoDatePart(r.validUntil),
      });
      out.set(r.studentId, list);
    }
    return out;
  } catch (e) {
    if (isPendingMigration(e)) return null;
    throw e;
  }
}

/**
 * Clearance of each student as of `asOfIso`, warning about records that run
 * out before `untilIso`. Null when clearance cannot be checked yet (migration
 * 48 not applied). With no requirements configured every student is cleared.
 */
export async function clearanceForStudents(
  exec: Exec,
  studentIds: readonly number[],
  asOfIso: string,
  untilIso: string | null,
  requirements?: readonly HealthRequirement[],
): Promise<Map<number, ClearanceResult> | null> {
  const reqs = requirements ?? (await getHealthRequirements());
  const records = await loadRecords(exec, studentIds);
  if (!records) return null;
  const out = new Map<number, ClearanceResult>();
  for (const id of studentIds) {
    out.set(id, evaluateClearance(reqs, records.get(id) ?? [], asOfIso, untilIso));
  }
  return out;
}

export type UpcomingPosting = { areaName: string; hospitalName: string; startDate: string; endDate: string };

/** Each student's current or next active posting (the earliest that has not ended). */
async function upcomingPostings(enrollmentIds: readonly number[], todayIso: string) {
  const out = new Map<number, UpcomingPosting>();
  if (enrollmentIds.length === 0) return out;
  const rows = await db
    .select({
      enrollmentId: clinicalPosting.enrollmentId,
      startDate: clinicalPosting.startDate,
      endDate: clinicalPosting.endDate,
      areaName: clinicalArea.name,
      hospitalName: hospital.name,
    })
    .from(clinicalPosting)
    .innerJoin(clinicalArea, eq(clinicalArea.areaId, clinicalPosting.areaId))
    .innerJoin(hospital, eq(hospital.hospitalId, clinicalArea.hospitalId))
    .where(
      and(
        inArray(clinicalPosting.enrollmentId, [...enrollmentIds]),
        eq(clinicalPosting.status, "active"),
        gte(clinicalPosting.endDate, todayIso),
      ),
    )
    .orderBy(asc(clinicalPosting.startDate));
  for (const r of rows) {
    if (out.has(r.enrollmentId)) continue;
    out.set(r.enrollmentId, {
      areaName: r.areaName,
      hospitalName: r.hospitalName,
      startDate: toIsoDatePart(r.startDate) ?? String(r.startDate),
      endDate: toIsoDatePart(r.endDate) ?? String(r.endDate),
    });
  }
  return out;
}

/** Window a student's clearance is judged over: their next posting, else today plus the expiry horizon. */
function windowFor(next: UpcomingPosting | undefined, todayIso: string): { asOf: string; until: string } {
  return next
    ? { asOf: clearanceAsOf(next.startDate, todayIso), until: next.endDate }
    : { asOf: todayIso, until: addDaysIso(todayIso, EXPIRY_HORIZON_DAYS) };
}

export type ClearanceBoardRow = {
  studentId: number;
  enrollmentId: number;
  name: string;
  admissionNo: string;
  rollNo: string | null;
  sectionName: string | null;
  next: UpcomingPosting | null;
  clearance: ClearanceResult;
};

export type ClearanceBoard = {
  requirements: HealthRequirement[];
  rows: ClearanceBoardRow[];
  pendingMigration: boolean;
  mode: ClearanceMode;
};

/** Every active student of a batch (or one section) with their clearance. */
export async function getClearanceBoard(params: {
  batchId: number;
  sectionId?: number | null;
}): Promise<ClearanceBoard> {
  const today = todayKolkataIso();
  const [requirements, mode] = await Promise.all([getHealthRequirements(), getClearanceMode()]);
  const conds = [eq(enrollment.batchId, params.batchId), eq(enrollment.status, "active")];
  if (params.sectionId) conds.push(eq(enrollment.sectionId, params.sectionId));
  const cls = await db
    .select({
      enrollmentId: enrollment.enrollmentId,
      studentId: student.studentId,
      name: student.name,
      admissionNo: student.admissionNo,
      rollNo: enrollment.rollNo,
      sectionName: section.name,
    })
    .from(enrollment)
    .innerJoin(student, eq(student.studentId, enrollment.studentId))
    .leftJoin(section, eq(section.sectionId, enrollment.sectionId))
    .where(and(...conds))
    .orderBy(asc(enrollment.rollNo), asc(student.name));

  const [records, next] = await Promise.all([
    loadRecords(
      db,
      cls.map((c) => c.studentId),
    ),
    upcomingPostings(
      cls.map((c) => c.enrollmentId),
      today,
    ),
  ]);
  const rows = cls.map((c) => {
    const n = next.get(c.enrollmentId);
    const w = windowFor(n, today);
    return {
      ...c,
      next: n ?? null,
      clearance: evaluateClearance(requirements, records?.get(c.studentId) ?? [], w.asOf, w.until),
    };
  });
  return { requirements, rows, pendingMigration: records === null, mode };
}

export type ClearanceRecordDTO = {
  healthId: number;
  checkupTypeId: number;
  checkupTypeLabel: string;
  checkupDate: string | null;
  outcome: string;
  validUntil: string | null;
  result: string | null;
  remarks: string | null;
  fileUrl: string | null;
  isActive: boolean;
  recordedBy: string | null;
  createdAt: string;
};

export type StudentClearance = {
  student: {
    studentId: number;
    name: string;
    studentNo: string;
    programmeName: string | null;
    batchName: string | null;
    enrollmentId: number | null;
  };
  requirements: HealthRequirement[];
  clearance: ClearanceResult;
  next: UpcomingPosting | null;
  records: ClearanceRecordDTO[];
  pendingMigration: boolean;
  mode: ClearanceMode;
};

/** One student's clearance and their records of the required types (inactive ones too). */
export async function getStudentClearance(studentId: number): Promise<StudentClearance | null> {
  const today = todayKolkataIso();
  const st = await db
    .select({
      studentId: student.studentId,
      name: student.name,
      studentNo,
      enrollmentId: enrollment.enrollmentId,
      programmeName: programme.name,
      batchName: batch.name,
    })
    .from(student)
    .leftJoin(enrollment, and(eq(enrollment.studentId, student.studentId), eq(enrollment.status, "active")))
    .leftJoin(batch, eq(batch.batchId, enrollment.batchId))
    .leftJoin(programme, eq(programme.programmeId, batch.programmeId))
    .where(eq(student.studentId, studentId))
    .limit(1);
  if (!st[0]) return null;
  const [requirements, mode] = await Promise.all([getHealthRequirements(), getClearanceMode()]);
  const next = st[0].enrollmentId ? (await upcomingPostings([st[0].enrollmentId], today)).get(st[0].enrollmentId) : undefined;
  const w = windowFor(next, today);
  const typeIds = requirements.map((r) => r.valueId);

  let records: ClearanceRecordDTO[] = [];
  let pendingMigration = false;
  try {
    if (typeIds.length) {
      const rows = await db
        .select({
          healthId: studentHealth.healthId,
          checkupTypeId: studentHealth.checkupTypeId,
          checkupDate: studentHealth.checkupDate,
          outcome: studentHealth.outcome,
          validUntil: studentHealth.validUntil,
          result: studentHealth.result,
          remarks: studentHealth.remarks,
          fileUrl: studentHealth.fileUrl,
          isActive: studentHealth.isActive,
          createdAt: studentHealth.createdAt,
          recordedBy: userAccount.username,
        })
        .from(studentHealth)
        .leftJoin(userAccount, eq(userAccount.userId, studentHealth.createdBy))
        .where(and(eq(studentHealth.studentId, studentId), inArray(studentHealth.checkupTypeId, typeIds)))
        .orderBy(asc(studentHealth.checkupDate), asc(studentHealth.healthId));
      const label = new Map(requirements.map((r) => [r.valueId, r.label]));
      records = rows.map((r) => ({
        healthId: r.healthId,
        checkupTypeId: r.checkupTypeId ?? 0,
        checkupTypeLabel: label.get(r.checkupTypeId ?? 0) ?? "",
        checkupDate: toIsoDatePart(r.checkupDate),
        outcome: r.outcome,
        validUntil: toIsoDatePart(r.validUntil),
        result: r.result,
        remarks: r.remarks,
        fileUrl: r.fileUrl,
        isActive: r.isActive === 1,
        recordedBy: r.recordedBy,
        createdAt: r.createdAt,
      }));
    }
  } catch (e) {
    if (!isPendingMigration(e)) throw e;
    pendingMigration = true;
  }
  const clearance = evaluateClearance(
    requirements,
    records.filter((r) => r.isActive),
    w.asOf,
    w.until,
  );
  return {
    student: {
      studentId: st[0].studentId,
      name: st[0].name,
      studentNo: st[0].studentNo,
      programmeName: st[0].programmeName,
      batchName: st[0].batchName,
      enrollmentId: st[0].enrollmentId,
    },
    requirements,
    clearance,
    next: next ?? null,
    records,
    pendingMigration,
    mode,
  };
}

/** Students on an active posting that has not ended who are not cleared for it (for the hub). */
export async function countUnclearedPostedStudents(): Promise<number | null> {
  const today = todayKolkataIso();
  if ((await getClearanceMode()) === "off") return 0;
  const rows = await db
    .select({
      studentId: enrollment.studentId,
      startDate: clinicalPosting.startDate,
      endDate: clinicalPosting.endDate,
    })
    .from(clinicalPosting)
    .innerJoin(enrollment, eq(enrollment.enrollmentId, clinicalPosting.enrollmentId))
    .where(and(eq(clinicalPosting.status, "active"), gte(clinicalPosting.endDate, today)));
  if (rows.length === 0) return 0;
  const requirements = await getHealthRequirements();
  if (requirements.length === 0) return 0;
  const records = await loadRecords(
    db,
    rows.map((r) => r.studentId),
  );
  if (!records) return null;
  const uncleared = new Set<number>();
  for (const r of rows) {
    const start = toIsoDatePart(r.startDate) ?? String(r.startDate);
    const res = evaluateClearance(requirements, records.get(r.studentId) ?? [], clearanceAsOf(start, today), null);
    if (!res.cleared) uncleared.add(r.studentId);
  }
  return uncleared.size;
}

// ---- Writes ------------------------------------------------------------------------------

export type ClearanceEntryInput = {
  studentId: number;
  checkupTypeId: number;
  checkupDate: string | null;
  outcome: string;
  validUntil: string | null;
};

/** Throws when the entry cannot be recorded; call it before saving the certificate so a refusal leaves no file. */
export async function checkClearanceEntry(input: ClearanceEntryInput): Promise<HealthRequirement> {
  const requirements = await getHealthRequirements();
  const req = requirements.find((r) => r.valueId === input.checkupTypeId);
  if (!req) throw new HealthClearanceError("Choose one of the required vaccinations or checkups.");
  const st = await db
    .select({ status: student.status })
    .from(student)
    .where(eq(student.studentId, input.studentId))
    .limit(1);
  if (!st[0]) throw new HealthClearanceError("Student not found.");
  const problem = healthRecordError({
    checkupDate: input.checkupDate,
    outcome: input.outcome,
    validUntil: input.validUntil,
    todayIso: todayKolkataIso(),
    dateRequired: true,
  });
  if (problem) throw new HealthClearanceError(problem);
  return req;
}

/** Records a dose, checkup or certificate of a required type for a student. */
export async function recordClearanceEntry(
  input: ClearanceEntryInput & { result: string | null; remarks: string | null; fileUrl: string | null },
  userId: number,
): Promise<number> {
  const req = await checkClearanceEntry(input);
  return addStudentHealthRecord(
    {
      studentId: input.studentId,
      checkupTypeId: req.valueId,
      checkupTypeLabel: req.label,
      checkupDate: input.checkupDate,
      result: input.result,
      outcome: input.outcome,
      validUntil: input.validUntil,
      remarks: input.remarks,
      fileUrl: input.fileUrl,
    },
    userId,
    "clinical.health.record",
  );
}

/** Marks a clearance record entered in error inactive (or restores it). */
export async function setClearanceEntryActive(params: {
  healthId: number;
  studentId: number;
  active: boolean;
  userId: number;
}): Promise<void> {
  const requirements = await getHealthRequirements();
  const row = await db
    .select({ checkupTypeId: studentHealth.checkupTypeId })
    .from(studentHealth)
    .where(and(eq(studentHealth.healthId, params.healthId), eq(studentHealth.studentId, params.studentId)))
    .limit(1);
  if (!row[0] || !requirements.some((r) => r.valueId === row[0].checkupTypeId)) {
    throw new HealthClearanceError("Clearance record not found for this student.");
  }
  await setStudentHealthActive({ ...params, auditPrefix: "clinical.health" });
}
