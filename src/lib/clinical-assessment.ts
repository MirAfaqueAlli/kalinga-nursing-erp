/**
 * C16b clinical assessment: case studies (care plans, case studies,
 * presentations… a student submits for a posting, which the supervisor marks or
 * returns) and the supervisor's clinical evaluation of each posting.
 *
 * Part of C16; this module writes `case_study` and `clinical_evaluation`.
 * Posting sign-off (`lib/clinical.ts`) reads them through
 * `assessmentStateByPosting`. Until migration 47 is applied the reads return
 * nothing (`isPendingMigration`), so the clinical pages keep working.
 */

import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";

import { db, withTransaction } from "@/db";
import {
  caseStudy,
  clinicalArea,
  clinicalEvaluation,
  clinicalPosting,
  clinicalRotation,
  enrollment,
  hospital,
  staff,
  student,
} from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import {
  canResubmitCaseStudy,
  canWithdrawCaseStudy,
  caseStudyReviewError,
  caseStudySubmitError,
  caseStudyTextError,
  evaluationRecordError,
  scoreError,
  workTypeMaxMarks,
  workTypeRequiresFile,
} from "@/lib/clinical-assessment-rules";
import { ClinicalError, postingDeptExpr, reachCondition } from "@/lib/clinical";
import { toIsoDatePart } from "@/lib/clinical-rules";
import { isPendingMigration } from "@/lib/db-errors";
import { todayKolkataIso } from "@/lib/leave-rules";
import { getMaster } from "@/lib/masters";
import { utcNowSql } from "@/lib/notice-rules";
import { rollNoShown } from "@/lib/roll-no";
import { getSetting } from "@/lib/settings";

const dec = (v: string | number | null | undefined): number | null => (v == null ? null : Number(v));
const fixed = (n: number) => n.toFixed(2);

/** Runs a read that touches the C16b columns; empty until migration 47 is applied. */
async function orPending<T>(read: () => Promise<T>, empty: T): Promise<{ value: T; pending: boolean }> {
  try {
    return { value: await read(), pending: false };
  } catch (e) {
    if (isPendingMigration(e)) return { value: empty, pending: true };
    throw e;
  }
}

const supervisorExpr = sql<number | null>`COALESCE(${clinicalRotation.supervisorStaffId}, ${clinicalPosting.supervisorStaffId})`;

// ---- Settings and work types ---------------------------------------------------

export type AssessmentConfig = {
  evaluationMaxScore: number;
  caseStudyMaxMarks: number;
  submitWindowDays: number;
};

const positive = (v: unknown, d: number, limit: number) =>
  Number.isFinite(Number(v)) && Number(v) > 0 && Number(v) <= limit ? Number(v) : d;

export async function getAssessmentConfig(): Promise<AssessmentConfig> {
  const [evMax, csMax, win] = await Promise.all([
    getSetting<number>("clinical.evaluation_max_score", 100),
    getSetting<number>("clinical.case_study_max_marks", 100),
    getSetting<number>("clinical.case_study_submit_days_after_posting", 7),
  ]);
  return {
    evaluationMaxScore: positive(evMax, 100, 1000),
    caseStudyMaxMarks: positive(csMax, 100, 999),
    submitWindowDays: Number.isFinite(Number(win)) && Number(win) >= 0 ? Math.floor(Number(win)) : 7,
  };
}

export type WorkTypeDTO = {
  code: string;
  label: string;
  isActive: boolean;
  requiresFile: boolean;
  maxMarks: number;
};

const FALLBACK_WORK_TYPES = [
  { code: "care_plan", label: "Nursing care plan", requiresFile: true },
  { code: "case_study", label: "Case study", requiresFile: true },
  { code: "case_presentation", label: "Case presentation", requiresFile: false },
];

export async function getWorkTypes(includeInactive = true): Promise<WorkTypeDTO[]> {
  const [rows, config] = await Promise.all([getMaster("clinical_work_type", { includeInactive }), getAssessmentConfig()]);
  if (rows.length === 0) {
    return FALLBACK_WORK_TYPES.map((t) => ({ ...t, isActive: true, maxMarks: config.caseStudyMaxMarks }));
  }
  return rows.map((r) => ({
    code: r.code,
    label: r.label,
    isActive: r.isActive,
    requiresFile: workTypeRequiresFile(r.extra),
    maxMarks: workTypeMaxMarks(r.extra, config.caseStudyMaxMarks),
  }));
}

// ---- Case studies: reads -------------------------------------------------------

export type CaseStudyDTO = {
  caseId: number;
  postingId: number;
  rotationId: number | null;
  workType: string | null;
  title: string;
  status: string;
  fileUrl: string | null;
  studentNote: string | null;
  submittedOn: string | null;
  marks: number | null;
  maxMarks: number | null;
  feedback: string | null;
  evaluatorName: string | null;
  markedAt: string | null;
  areaName: string;
  hospitalName: string;
  postingStatus: string;
  postingStart: string | null;
  postingEnd: string | null;
};

function caseStudySelect() {
  return db
    .select({
      caseId: caseStudy.caseId,
      postingId: caseStudy.postingId,
      rotationId: clinicalPosting.rotationId,
      workType: caseStudy.workType,
      title: caseStudy.title,
      status: caseStudy.status,
      fileUrl: caseStudy.fileUrl,
      studentNote: caseStudy.studentNote,
      submittedOn: caseStudy.submittedOn,
      marks: caseStudy.marks,
      maxMarks: caseStudy.maxMarks,
      feedback: caseStudy.feedback,
      evaluatorName: staff.name,
      markedAt: caseStudy.markedAt,
      areaName: clinicalArea.name,
      hospitalName: hospital.name,
      postingStatus: clinicalPosting.status,
      postingStart: clinicalPosting.startDate,
      postingEnd: clinicalPosting.endDate,
      studentId: student.studentId,
      studentName: student.name,
      admissionNo: student.admissionNo,
      rollNo: rollNoShown,
      supervisorStaffId: supervisorExpr,
    })
    .from(caseStudy)
    .innerJoin(clinicalPosting, eq(clinicalPosting.postingId, caseStudy.postingId))
    .leftJoin(clinicalRotation, eq(clinicalRotation.rotationId, clinicalPosting.rotationId))
    .innerJoin(clinicalArea, eq(clinicalArea.areaId, clinicalPosting.areaId))
    .innerJoin(hospital, eq(hospital.hospitalId, clinicalArea.hospitalId))
    .innerJoin(enrollment, eq(enrollment.enrollmentId, clinicalPosting.enrollmentId))
    .innerJoin(student, eq(student.studentId, enrollment.studentId))
    .leftJoin(staff, eq(staff.staffId, caseStudy.evaluatorStaffId));
}

type CaseStudyRow = Awaited<ReturnType<ReturnType<typeof caseStudySelect>["execute"]>>[number];

export type CaseStudyQueueItemDTO = CaseStudyDTO & {
  studentId: number;
  studentName: string;
  admissionNo: string;
  rollNo: string | null;
  supervisorStaffId: number | null;
};

function toCaseStudy(r: CaseStudyRow): CaseStudyQueueItemDTO {
  return {
    ...r,
    submittedOn: toIsoDatePart(r.submittedOn),
    postingStart: toIsoDatePart(r.postingStart),
    postingEnd: toIsoDatePart(r.postingEnd),
    marks: dec(r.marks),
    maxMarks: dec(r.maxMarks),
    supervisorStaffId: r.supervisorStaffId == null ? null : Number(r.supervisorStaffId),
  };
}

/** Case studies on one supervisor's rotations (all rotations when null), by status. */
export async function listCaseStudyQueue(params: {
  supervisorStaffId: number | null;
  /** Also the work of these departments' students (a department head's). */
  deptIds?: readonly number[];
  status: "submitted" | "returned" | "marked";
}): Promise<{ items: CaseStudyQueueItemDTO[]; pendingMigration: boolean }> {
  const conds = [eq(caseStudy.status, params.status)];
  const reach = reachCondition(supervisorExpr, postingDeptExpr, params.supervisorStaffId, params.deptIds);
  if (reach) conds.push(reach);
  const res = await orPending(
    () =>
      caseStudySelect()
        .where(and(...conds))
        .orderBy(
          params.status === "marked" ? desc(caseStudy.markedAt) : asc(caseStudy.submittedOn),
          asc(caseStudy.caseId),
        )
        .limit(300),
    [] as CaseStudyRow[],
  );
  return { items: res.value.map(toCaseStudy), pendingMigration: res.pending };
}

export async function countCaseStudiesAwaiting(
  supervisorStaffId?: number | null,
  deptIds?: readonly number[],
): Promise<number> {
  const conds = [eq(caseStudy.status, "submitted")];
  const reach = reachCondition(supervisorExpr, postingDeptExpr, supervisorStaffId, deptIds);
  if (reach) conds.push(reach);
  const res = await orPending(
    () =>
      db
        .select({ n: sql<number>`COUNT(*)` })
        .from(caseStudy)
        .innerJoin(clinicalPosting, eq(clinicalPosting.postingId, caseStudy.postingId))
        .leftJoin(clinicalRotation, eq(clinicalRotation.rotationId, clinicalPosting.rotationId))
        .where(and(...conds)),
    [{ n: 0 }],
  );
  return Number(res.value[0]?.n ?? 0);
}

/** Supervisor responsible for a case study's posting (rotation supervisor first). */
export async function getCaseStudySupervisor(
  caseId: number,
): Promise<{ supervisorStaffId: number | null; deptId: number | null } | null> {
  const rows = await db
    .select({ sup: supervisorExpr, deptId: postingDeptExpr })
    .from(caseStudy)
    .innerJoin(clinicalPosting, eq(clinicalPosting.postingId, caseStudy.postingId))
    .leftJoin(clinicalRotation, eq(clinicalRotation.rotationId, clinicalPosting.rotationId))
    .where(eq(caseStudy.caseId, caseId))
    .limit(1);
  if (!rows[0]) return null;
  return {
    supervisorStaffId: rows[0].sup == null ? null : Number(rows[0].sup),
    deptId: rows[0].deptId == null ? null : Number(rows[0].deptId),
  };
}

// ---- Evaluations: reads --------------------------------------------------------

export type EvaluationDTO = {
  evalId: number;
  postingId: number;
  score: number | null;
  maxScore: number | null;
  evalDate: string | null;
  comments: string | null;
  evaluatorName: string | null;
  areaName: string;
  hospitalName: string;
  postingStart: string | null;
  postingEnd: string | null;
};

export type StudentAssessmentDTO = {
  caseStudies: CaseStudyDTO[];
  evaluations: EvaluationDTO[];
  workTypes: WorkTypeDTO[];
  config: AssessmentConfig;
  pendingMigration: boolean;
};

/** A student's case studies and posting evaluations, newest first. */
export async function getStudentAssessment(studentId: number): Promise<StudentAssessmentDTO> {
  const [cs, ev, workTypes, config] = await Promise.all([
    orPending(
      () => caseStudySelect().where(eq(student.studentId, studentId)).orderBy(desc(caseStudy.caseId)),
      [] as CaseStudyRow[],
    ),
    orPending(
      () =>
        db
          .select({
            evalId: clinicalEvaluation.evalId,
            postingId: clinicalEvaluation.postingId,
            score: clinicalEvaluation.score,
            maxScore: clinicalEvaluation.maxScore,
            evalDate: clinicalEvaluation.evalDate,
            comments: clinicalEvaluation.comments,
            evaluatorName: staff.name,
            areaName: clinicalArea.name,
            hospitalName: hospital.name,
            postingStart: clinicalPosting.startDate,
            postingEnd: clinicalPosting.endDate,
            recordedBy: clinicalEvaluation.recordedBy,
          })
          .from(clinicalEvaluation)
          .innerJoin(clinicalPosting, eq(clinicalPosting.postingId, clinicalEvaluation.postingId))
          .innerJoin(clinicalArea, eq(clinicalArea.areaId, clinicalPosting.areaId))
          .innerJoin(hospital, eq(hospital.hospitalId, clinicalArea.hospitalId))
          .innerJoin(enrollment, eq(enrollment.enrollmentId, clinicalPosting.enrollmentId))
          .leftJoin(staff, eq(staff.staffId, clinicalEvaluation.evaluatorStaffId))
          .where(eq(enrollment.studentId, studentId))
          .orderBy(desc(clinicalPosting.startDate)),
      [] as Array<{
        evalId: number;
        postingId: number;
        score: string | null;
        maxScore: string | null;
        evalDate: string | null;
        comments: string | null;
        evaluatorName: string | null;
        areaName: string;
        hospitalName: string;
        postingStart: string | null;
        postingEnd: string | null;
        recordedBy: number | null;
      }>,
    ),
    getWorkTypes(true),
    getAssessmentConfig(),
  ]);
  return {
    caseStudies: cs.value.map(toCaseStudy),
    evaluations: ev.value.map((e) => ({
      evalId: e.evalId,
      postingId: e.postingId,
      score: dec(e.score),
      maxScore: dec(e.maxScore),
      evalDate: toIsoDatePart(e.evalDate),
      comments: e.comments,
      evaluatorName: e.evaluatorName,
      areaName: e.areaName,
      hospitalName: e.hospitalName,
      postingStart: toIsoDatePart(e.postingStart),
      postingEnd: toIsoDatePart(e.postingEnd),
    })),
    workTypes,
    config,
    pendingMigration: cs.pending || ev.pending,
  };
}

export type EvaluationSheetRowDTO = {
  postingId: number;
  name: string;
  admissionNo: string;
  rollNo: string | null;
  postingStatus: string;
  postingStart: string | null;
  score: number | null;
  maxScore: number | null;
  evalDate: string | null;
  comments: string | null;
  evaluatorName: string | null;
};

/** Students on a rotation (running and signed off) with their evaluation, if recorded. */
export async function getEvaluationSheet(
  rotationId: number,
): Promise<{ rows: EvaluationSheetRowDTO[]; pendingMigration: boolean }> {
  const res = await orPending(
    () =>
      db
        .select({
          postingId: clinicalPosting.postingId,
          name: student.name,
          admissionNo: student.admissionNo,
          rollNo: rollNoShown,
          postingStatus: clinicalPosting.status,
          postingStart: clinicalPosting.startDate,
          score: clinicalEvaluation.score,
          maxScore: clinicalEvaluation.maxScore,
          evalDate: clinicalEvaluation.evalDate,
          comments: clinicalEvaluation.comments,
          evaluatorName: staff.name,
        })
        .from(clinicalPosting)
        .innerJoin(enrollment, eq(enrollment.enrollmentId, clinicalPosting.enrollmentId))
        .innerJoin(student, eq(student.studentId, enrollment.studentId))
        .leftJoin(clinicalEvaluation, eq(clinicalEvaluation.postingId, clinicalPosting.postingId))
        .leftJoin(staff, eq(staff.staffId, clinicalEvaluation.evaluatorStaffId))
        .where(
          and(
            eq(clinicalPosting.rotationId, rotationId),
            inArray(clinicalPosting.status, ["active", "completed"]),
          ),
        )
        .orderBy(asc(rollNoShown), asc(student.name)),
    [] as Array<{
      postingId: number;
      name: string;
      admissionNo: string;
      rollNo: string | null;
      postingStatus: string;
      postingStart: string | null;
      score: string | null;
      maxScore: string | null;
      evalDate: string | null;
      comments: string | null;
      evaluatorName: string | null;
    }>,
  );
  return {
    rows: res.value.map((r) => ({
      ...r,
      postingStart: toIsoDatePart(r.postingStart),
      score: dec(r.score),
      maxScore: dec(r.maxScore),
      evalDate: toIsoDatePart(r.evalDate),
    })),
    pendingMigration: res.pending,
  };
}

// ---- Case studies: student writes ------------------------------------------------

async function loadStudentPosting(postingId: number) {
  const rows = await db
    .select({
      status: clinicalPosting.status,
      startDate: clinicalPosting.startDate,
      endDate: clinicalPosting.endDate,
      studentId: enrollment.studentId,
    })
    .from(clinicalPosting)
    .innerJoin(enrollment, eq(enrollment.enrollmentId, clinicalPosting.enrollmentId))
    .where(eq(clinicalPosting.postingId, postingId))
    .limit(1);
  return rows[0] ?? null;
}

export async function submitCaseStudy(params: {
  studentId: number;
  userId: number;
  postingId: number;
  workType: string;
  title: string;
  note: string | null;
  fileUrl: string | null;
}): Promise<number> {
  const posting = await loadStudentPosting(params.postingId);
  if (!posting || posting.studentId !== params.studentId) throw new ClinicalError("Choose one of your postings.");
  const [config, types] = await Promise.all([getAssessmentConfig(), getWorkTypes(false)]);
  const windowErr = caseStudySubmitError(posting, todayKolkataIso(), config.submitWindowDays);
  if (windowErr) throw new ClinicalError(windowErr);
  const type = types.find((t) => t.code === params.workType);
  if (!type) throw new ClinicalError("Choose the kind of work.");
  const textErr = caseStudyTextError(params.title, params.note);
  if (textErr) throw new ClinicalError(textErr);
  if (type.requiresFile && !params.fileUrl) throw new ClinicalError(`Attach the ${type.label.toLowerCase()} as a PDF or image.`);

  return withTransaction(async (tx) => {
    const [res] = await tx.insert(caseStudy).values({
      postingId: params.postingId,
      workType: type.code,
      title: params.title.trim(),
      status: "submitted",
      fileUrl: params.fileUrl,
      studentNote: params.note,
      submittedOn: todayKolkataIso(),
      maxMarks: fixed(type.maxMarks),
      submittedBy: params.userId,
    });
    const caseId = Number(res.insertId);
    await recordAudit(
      {
        userId: params.userId,
        action: "clinical.casestudy.submit",
        entityName: "case_study",
        entityId: caseId,
        newValue: { postingId: params.postingId, workType: type.code, title: params.title.trim(), fileUrl: params.fileUrl },
      },
      tx,
    );
    return caseId;
  });
}

async function loadOwnCaseStudy(caseId: number, studentId: number) {
  const rows = await db
    .select({
      status: caseStudy.status,
      workType: caseStudy.workType,
      fileUrl: caseStudy.fileUrl,
      studentNote: caseStudy.studentNote,
      postingStatus: clinicalPosting.status,
      startDate: clinicalPosting.startDate,
      endDate: clinicalPosting.endDate,
      studentId: enrollment.studentId,
    })
    .from(caseStudy)
    .innerJoin(clinicalPosting, eq(clinicalPosting.postingId, caseStudy.postingId))
    .innerJoin(enrollment, eq(enrollment.enrollmentId, clinicalPosting.enrollmentId))
    .where(eq(caseStudy.caseId, caseId))
    .limit(1);
  const row = rows[0];
  if (!row || row.studentId !== studentId) throw new ClinicalError("Work not found.");
  return row;
}

/** The student uploads a revised version of work returned for rework. */
export async function resubmitCaseStudy(params: {
  studentId: number;
  userId: number;
  caseId: number;
  note: string | null;
  fileUrl: string | null;
}): Promise<void> {
  const cur = await loadOwnCaseStudy(params.caseId, params.studentId);
  if (!canResubmitCaseStudy(cur.status)) throw new ClinicalError("Only work returned for rework can be resubmitted.");
  const config = await getAssessmentConfig();
  const windowErr = caseStudySubmitError(
    { status: cur.postingStatus, startDate: cur.startDate, endDate: cur.endDate },
    todayKolkataIso(),
    config.submitWindowDays,
  );
  if (windowErr) throw new ClinicalError(windowErr);
  if (params.note && params.note.length > 1000) throw new ClinicalError("The note can be at most 1000 characters.");
  const types = await getWorkTypes(true);
  const type = types.find((t) => t.code === cur.workType);
  if ((type?.requiresFile ?? true) && !params.fileUrl) throw new ClinicalError("Attach the revised version.");

  await withTransaction(async (tx) => {
    const [res] = await tx
      .update(caseStudy)
      .set({
        status: "submitted",
        fileUrl: params.fileUrl ?? cur.fileUrl,
        studentNote: params.note ?? cur.studentNote,
        submittedOn: todayKolkataIso(),
        updatedAt: utcNowSql(),
      })
      .where(and(eq(caseStudy.caseId, params.caseId), eq(caseStudy.status, "returned")));
    if (res.affectedRows !== 1) throw new ClinicalError("This work is no longer waiting for rework.");
    await recordAudit(
      {
        userId: params.userId,
        action: "clinical.casestudy.resubmit",
        entityName: "case_study",
        entityId: params.caseId,
        oldValue: { status: "returned", fileUrl: cur.fileUrl },
        newValue: { status: "submitted", fileUrl: params.fileUrl ?? cur.fileUrl },
      },
      tx,
    );
  });
}

export async function withdrawCaseStudy(params: { studentId: number; userId: number; caseId: number }): Promise<void> {
  const cur = await loadOwnCaseStudy(params.caseId, params.studentId);
  if (!canWithdrawCaseStudy(cur.status)) throw new ClinicalError("Marked work cannot be withdrawn.");
  await withTransaction(async (tx) => {
    const [res] = await tx
      .update(caseStudy)
      .set({ status: "withdrawn", updatedAt: utcNowSql() })
      .where(and(eq(caseStudy.caseId, params.caseId), inArray(caseStudy.status, ["submitted", "returned"])));
    if (res.affectedRows !== 1) throw new ClinicalError("This work has already been marked or withdrawn.");
    await recordAudit(
      {
        userId: params.userId,
        action: "clinical.casestudy.withdraw",
        entityName: "case_study",
        entityId: params.caseId,
        oldValue: { status: cur.status },
        newValue: { status: "withdrawn" },
      },
      tx,
    );
  });
}

// ---- Case studies: staff review ----------------------------------------------------

/** Marks submitted work (or revises marked work), or returns it for rework. Row-locked and audited. */
export async function reviewCaseStudy(params: {
  caseId: number;
  action: "mark" | "return";
  marks: number | null;
  maxMarks: number | null;
  feedback: string | null;
  reviewerStaffId: number | null;
  userId: number;
}): Promise<void> {
  await withTransaction(async (tx) => {
    const rows = await tx
      .select({
        status: caseStudy.status,
        marks: caseStudy.marks,
        maxMarks: caseStudy.maxMarks,
        feedback: caseStudy.feedback,
        postingStatus: clinicalPosting.status,
      })
      .from(caseStudy)
      .innerJoin(clinicalPosting, eq(clinicalPosting.postingId, caseStudy.postingId))
      .where(eq(caseStudy.caseId, params.caseId))
      .for("update")
      .limit(1);
    const cur = rows[0];
    if (!cur) throw new ClinicalError("Work not found.");
    const err = caseStudyReviewError({
      action: params.action,
      status: cur.status,
      postingStatus: cur.postingStatus,
      feedback: params.feedback,
    });
    if (err) throw new ClinicalError(err);
    const now = utcNowSql();

    if (params.action === "return") {
      await tx
        .update(caseStudy)
        .set({ status: "returned", feedback: params.feedback, evaluatorStaffId: params.reviewerStaffId, updatedAt: now })
        .where(eq(caseStudy.caseId, params.caseId));
      await recordAudit(
        {
          userId: params.userId,
          action: "clinical.casestudy.return",
          entityName: "case_study",
          entityId: params.caseId,
          oldValue: { status: cur.status },
          newValue: { status: "returned", feedback: params.feedback },
        },
        tx,
      );
      return;
    }

    const max = params.maxMarks ?? dec(cur.maxMarks) ?? 100;
    const marks = params.marks;
    if (marks == null) throw new ClinicalError("Enter the marks.");
    const scoreErr = scoreError(marks, max);
    if (scoreErr) throw new ClinicalError(scoreErr);
    await tx
      .update(caseStudy)
      .set({
        status: "marked",
        marks: fixed(marks),
        maxMarks: fixed(max),
        feedback: params.feedback,
        evaluatorStaffId: params.reviewerStaffId,
        markedAt: now,
        markedBy: params.userId,
        updatedAt: now,
      })
      .where(eq(caseStudy.caseId, params.caseId));
    await recordAudit(
      {
        userId: params.userId,
        action: cur.status === "marked" ? "clinical.casestudy.remark" : "clinical.casestudy.mark",
        entityName: "case_study",
        entityId: params.caseId,
        oldValue: { status: cur.status, marks: dec(cur.marks), maxMarks: dec(cur.maxMarks), feedback: cur.feedback },
        newValue: { status: "marked", marks, maxMarks: max, feedback: params.feedback },
      },
      tx,
    );
  });
}

// ---- Evaluations: writes -------------------------------------------------------

export type EvaluationEntry = {
  postingId: number;
  score: number;
  maxScore: number;
  evalDate: string;
  comments: string | null;
};

/**
 * Records or revises evaluations for students on one rotation. Every entry is
 * checked before anything is written; one audit row per posting.
 */
export async function saveEvaluations(params: {
  rotationId: number;
  entries: EvaluationEntry[];
  evaluatorStaffId: number | null;
  userId: number;
}): Promise<{ recorded: number; updated: number }> {
  if (params.entries.length === 0) return { recorded: 0, updated: 0 };
  const today = todayKolkataIso();
  return withTransaction(async (tx) => {
    const ids = params.entries.map((e) => e.postingId);
    const postings = await tx
      .select({
        postingId: clinicalPosting.postingId,
        rotationId: clinicalPosting.rotationId,
        status: clinicalPosting.status,
        startDate: clinicalPosting.startDate,
        endDate: clinicalPosting.endDate,
      })
      .from(clinicalPosting)
      .where(inArray(clinicalPosting.postingId, ids))
      .for("update");
    const byId = new Map(postings.map((p) => [p.postingId, p]));
    const existing = await tx.select().from(clinicalEvaluation).where(inArray(clinicalEvaluation.postingId, ids));
    const old = new Map(existing.map((e) => [e.postingId, e]));

    for (const e of params.entries) {
      const p = byId.get(e.postingId);
      if (!p || p.rotationId !== params.rotationId) throw new ClinicalError("A student in the sheet is not posted to this rotation.");
      const dateErr = evaluationRecordError(p, e.evalDate, today);
      if (dateErr) throw new ClinicalError(dateErr);
      const sErr = scoreError(e.score, e.maxScore, 1000);
      if (sErr) throw new ClinicalError(sErr);
      if (e.comments && e.comments.length > 2000) throw new ClinicalError("Comments can be at most 2000 characters.");
    }

    let recorded = 0;
    let updated = 0;
    const now = utcNowSql();
    for (const e of params.entries) {
      const prev = old.get(e.postingId);
      const values = {
        score: fixed(e.score),
        maxScore: fixed(e.maxScore),
        evalDate: e.evalDate,
        comments: e.comments,
        evaluatorStaffId: params.evaluatorStaffId,
        recordedBy: params.userId,
      };
      if (prev) {
        const same =
          dec(prev.score) === e.score &&
          dec(prev.maxScore) === e.maxScore &&
          toIsoDatePart(prev.evalDate) === e.evalDate &&
          (prev.comments ?? null) === e.comments;
        if (same) continue;
        await tx.update(clinicalEvaluation).set({ ...values, updatedAt: now }).where(eq(clinicalEvaluation.evalId, prev.evalId));
        updated++;
      } else {
        await tx.insert(clinicalEvaluation).values({ postingId: e.postingId, ...values });
        recorded++;
      }
      await recordAudit(
        {
          userId: params.userId,
          action: prev ? "clinical.evaluation.update" : "clinical.evaluation.record",
          entityName: "clinical_posting",
          entityId: e.postingId,
          oldValue: prev
            ? { score: dec(prev.score), maxScore: dec(prev.maxScore), evalDate: toIsoDatePart(prev.evalDate), comments: prev.comments }
            : null,
          newValue: { score: e.score, maxScore: e.maxScore, evalDate: e.evalDate, comments: e.comments },
        },
        tx,
      );
    }
    return { recorded, updated };
  });
}
