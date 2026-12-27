/**
 * C14 Exams: exams and their papers (built from the curriculum's assessment
 * components and the batch's course offerings), mark entry and locking,
 * publishing results, hall tickets, re-evaluation, supplementary exams and
 * marksheets, plus the year-wise result for the docbook.
 *
 * This module owns `exam`, `exam_schedule`, `mark`, `hall_ticket`, `result`,
 * `reevaluation_request`, `supplementary_registration` and `marksheet`.
 * Re-evaluation and supplementary fees go through C11's `createInvoiceLine`
 * (one billing flow); attendance eligibility comes from C8's `isEligible`.
 */

import { and, asc, desc, eq, inArray, isNotNull, isNull, ne, notInArray, or, sql } from "drizzle-orm";

import { db, withTransaction, type Tx } from "@/db";
import {
  academicYear,
  assessmentComponent,
  batch,
  course,
  courseOffering,
  curriculumCourse,
  enrollment,
  exam,
  examOption,
  examPaperInternal,
  examPassMark,
  examSchedule,
  examType,
  feeHead,
  gradeScale,
  hallTicket,
  invoice,
  mark,
  marksheet,
  offeringFaculty,
  payment,
  programme,
  reevaluationRequest,
  result,
  staff,
  student,
  supplementaryRegistration,
} from "@/db/schema";
import { isEligible } from "@/lib/attendance";
import { recordAudit } from "@/lib/audit";
import { createInvoiceLine, getDues } from "@/lib/billing";
import { getClinicalHoursShortages } from "@/lib/clinical";
import type { ClinicalHoursShortage } from "@/lib/clinical-training-rules";
import { getDivisionRules, getGradeScale } from "@/lib/curriculum";
import { isPendingMigration } from "@/lib/db-errors";
import { examBansOf } from "@/lib/discipline-effects";
import { examInBan } from "@/lib/discipline-rules";
import { EXAM_EMAILS, queueExamEmails, type QueuedExamEmails } from "@/lib/exam-notify";
import {
  BLOCK_REASON_SEPARATOR,
  EXAM_NOT_ON,
  banHold,
  banReason,
  buildYearResult,
  clinicalHoursCutoff,
  computeExamResult,
  examStarted,
  examStatusChangeError,
  formatSerial,
  duesHold,
  hallTicketEmailEvent,
  heldTicketNextStep,
  resultEmailLines,
  isBanReason,
  splitBlockReasons,
  hallTicketBlockReasons,
  hallTicketState,
  keepsIssuedTicket,
  kindAllowsReevaluation,
  lockedPaperTicketError,
  hasHallTickets,
  markEntryBlockReason,
  needsSupplementary,
  paperOutcome,
  passMarksFor,
  parseMarkEntry,
  checkTeacherReview,
  reevaluationDecision,
  reevaluationWindow,
  releaseResultError,
  sitsWithTicket,
  uncheckedTicketsError,
  withholdResultError,
  type ExamEmailNotice,
  type ExamKind,
  type MarksBy,
  type HallTicketState,
  type PaperMark,
  type PaperOutcome,
  type PublishedMark,
  type YearCourse,
  type YearResult,
  type ResultStatus,
} from "@/lib/exam-rules";
import { todayKolkataIso } from "@/lib/leave-rules";
import { orNone } from "@/lib/days-off";
import { getMaster } from "@/lib/masters";
import { dispatchOutboxIds } from "@/lib/messaging/outbox";
import { utcNowSql } from "@/lib/notice-rules";
import { markText, marksLate, sameMark } from "@/lib/exam-marks-rules";
import { passPercentOf, passPercents } from "@/lib/exam-pass";
import { internalPartsOfPapers, examRolls, type InternalPart } from "@/lib/exam-rolls";
import { inOrder } from "@/lib/exam-schedule-rules";
import { getSetting } from "@/lib/settings";
import { sendUpdate } from "@/lib/user-updates";
import { listTaughtOfferingIds } from "@/lib/teaching-access";

/** A rule broken by an exam write; the message is safe to show. */
export class ExamError extends Error {}

type Runner = Tx | typeof db;

/** Enrollment statuses that still belong on an exam roster (dropped students do not). */
const ROSTER_STATUSES = ["active", "promoted", "detained", "passed_out"];

const n = (v: unknown): number | null => (v == null ? null : Number(v));
const markStr = (v: number | null) => (v == null ? null : v.toFixed(2));

/** Hall-ticket state of each enrollment in an exam (`none` when never checked). */
export async function ticketStates(runner: Runner, examId: number, enrollmentIds: number[]): Promise<Map<number, HallTicketState>> {
  const out = new Map<number, HallTicketState>(enrollmentIds.map((id) => [id, "none"]));
  if (enrollmentIds.length === 0) return out;
  const rows = await runner
    .select({ enrollmentId: hallTicket.enrollmentId, isEligible: hallTicket.isEligible })
    .from(hallTicket)
    .where(and(eq(hallTicket.examId, examId), inArray(hallTicket.enrollmentId, enrollmentIds)));
  for (const r of rows) out.set(r.enrollmentId, hallTicketState(r));
  return out;
}

/** Whether the college gives a hall ticket for this exam. */
async function usesTickets(runner: Runner, e: { examId: number; kind: string }): Promise<boolean> {
  const [x] = await runner.select({ hallTicket: examOption.hallTicket }).from(examOption).where(eq(examOption.examId, e.examId)).limit(1);
  return hasHallTickets({ kind: e.kind, hallTicket: x?.hallTicket });
}

/** Roster students who have never been checked for a hall ticket (hall-ticket exams only). */
async function uncheckedTicketNames(runner: Runner, e: ExamScope, scheduleIds: number[]): Promise<string[]> {
  if (!(await usesTickets(runner, e))) return [];
  const roster = await examRoster(runner, e, scheduleIds);
  const states = await ticketStates(runner, e.examId, roster.map((r) => r.enrollmentId));
  return roster.filter((r) => states.get(r.enrollmentId) === "none").map((r) => r.rollNo ?? r.name);
}

/** Sends emails queued in a transaction, once it has committed. Never throws. */
async function sendAfterCommit(ids: number[]): Promise<void> {
  if (ids.length) await dispatchOutboxIds(ids, { background: ids.length > 10 });
}

/** One notice for emails queued with two templates. */
function mergeEmailNotices(a: ExamEmailNotice, b: ExamEmailNotice): ExamEmailNotice {
  return {
    skipped: a.skipped && b.skipped ? "off" : null,
    emailed: a.emailed + b.emailed,
    withoutEmail: [...a.withoutEmail, ...b.withoutEmail],
  };
}

type ExamForEmail = { examId: number; name: string; kind: string; startDate: string | null; endDate: string | null };

/**
 * Queues the "results published" or "result released" email to each student
 * whose result is not withheld (all of the exam's results, or only `resultIds`).
 */
async function queueResultEmails(
  tx: Tx,
  e: ExamForEmail,
  opts: { templateCode: typeof EXAM_EMAILS.resultPublished | typeof EXAM_EMAILS.resultReleased; publishedOn: string | null; windowDays: number; resultIds?: number[] },
): Promise<QueuedExamEmails> {
  const rows = await tx
    .select({
      resultId: result.resultId,
      enrollmentId: result.enrollmentId,
      status: result.status,
      pct: result.percentage,
      grade: gradeScale.grade,
      failedPapers: result.failedPapers,
      withheldAt: result.withheldAt,
      withheldReason: result.withheldReason,
    })
    .from(result)
    .leftJoin(gradeScale, eq(result.gradeId, gradeScale.gradeId))
    .where(and(eq(result.examId, e.examId), opts.resultIds ? inArray(result.resultId, opts.resultIds) : undefined));
  const win = reevaluationWindow({ publishedOn: opts.publishedOn, windowDays: opts.windowDays, today: todayKolkataIso() });
  const open = rows.filter((r) => r.withheldAt == null);
  const resultOf = new Map(rows.map((r) => [r.enrollmentId, r.resultId]));
  // On publishing, a student whose result is withheld is told only that.
  const withheld =
    opts.templateCode === EXAM_EMAILS.resultPublished
      ? await queueExamEmails(tx, {
          templateCode: EXAM_EMAILS.resultWithheld,
          exam: e,
          students: rows.filter((r) => r.withheldAt != null).map((r) => ({ enrollmentId: r.enrollmentId, variables: { reason: r.withheldReason ?? "" } })),
          relatedEntity: "result",
          relatedId: (enrollmentId) => resultOf.get(enrollmentId) ?? e.examId,
        })
      : null;
  const results = await queueExamEmails(tx, {
    templateCode: opts.templateCode,
    exam: e,
    students: open.map((r) => {
      const lines = resultEmailLines({
        status: r.status,
        percentage: n(r.pct),
        grade: r.grade,
        failedPapers: r.failedPapers ?? 0,
        examKind: e.kind,
        reevaluationClosesOn: win.open ? win.closesOn : null,
      });
      return { enrollmentId: r.enrollmentId, variables: { outcome: lines.outcome, next_step: lines.nextStep } };
    }),
    relatedEntity: "result",
    relatedId: (enrollmentId) => resultOf.get(enrollmentId) ?? e.examId,
  });
  if (!withheld || rows.every((r) => r.withheldAt == null)) return results;
  return {
    outboxIds: [...results.outboxIds, ...withheld.outboxIds],
    notice: open.length ? mergeEmailNotices(results.notice, withheld.notice) : withheld.notice,
  };
}

/** Queues the "hall ticket issued" or "held back" email to students whose ticket state changed. */
async function queueTicketEmails(
  tx: Tx,
  e: { examId: number; name: string; startDate: string | null; endDate: string | null },
  changes: ReadonlyArray<{ enrollmentId: number; event: "issued" | "held"; blockReason: string | null }>,
): Promise<QueuedExamEmails> {
  const issued = await queueExamEmails(tx, {
    templateCode: EXAM_EMAILS.ticketIssued,
    exam: e,
    students: changes.filter((c) => c.event === "issued").map((c) => ({ enrollmentId: c.enrollmentId })),
  });
  const held = await queueExamEmails(tx, {
    templateCode: EXAM_EMAILS.ticketHeld,
    exam: e,
    students: changes
      .filter((c) => c.event === "held")
      .map((c) => ({
        enrollmentId: c.enrollmentId,
        variables: {
          reasons: splitBlockReasons(c.blockReason).map((r) => `- ${r}`).join("\n") || "- Not recorded",
          next_step: heldTicketNextStep(c.blockReason),
        },
      })),
  });
  await tellTickets(tx, e, changes);
  const anyHeld = changes.some((c) => c.event === "held");
  const anyIssued = changes.some((c) => c.event === "issued");
  const notice = anyHeld && anyIssued ? mergeEmailNotices(issued.notice, held.notice) : anyHeld ? held.notice : issued.notice;
  return { outboxIds: [...issued.outboxIds, ...held.outboxIds], notice };
}

/** The same in the students' bells: the ticket is ready, or held back and why. */
async function tellTickets(tx: Tx, e: { name: string }, changes: ReadonlyArray<{ enrollmentId: number; event: "issued" | "held"; blockReason: string | null }>) {
  if (changes.length === 0) return;
  const users = new Map(
    (
      await tx
        .select({ enrollmentId: enrollment.enrollmentId, userId: student.userId })
        .from(enrollment)
        .innerJoin(student, eq(enrollment.studentId, student.studentId))
        .where(inArray(enrollment.enrollmentId, changes.map((c) => c.enrollmentId)))
    ).map((x) => [x.enrollmentId, x.userId]),
  );
  const byText = new Map<string, Array<number | null>>();
  for (const c of changes) {
    const body = c.event === "issued" ? "" : splitBlockReasons(c.blockReason).join(". ") || "Ask the exam office why.";
    byText.set(body, [...(byText.get(body) ?? []), users.get(c.enrollmentId) ?? null]);
  }
  for (const [body, ids] of byText) {
    await sendUpdate(
      ids,
      body
        ? { kind: "exam.held", title: `Hall ticket held back: ${e.name}`, body, link: "/exams/my" }
        : { kind: "exam.ticket", title: `Your hall ticket is ready: ${e.name}`, body: "You can print it.", link: "/exams/my" },
      tx,
    );
  }
}

// ---- Settings ----------------------------------------------------------------

export type ExamConfig = {
  blockOnAttendance: boolean;
  blockOnDues: boolean;
  duesTolerance: number;
  blockOnClinicalHours: boolean;
  clinicalHoursMinPercent: number;
  reevaluationWindowDays: number;
  supplementaryFeePerPaper: number;
  feeHeadName: string;
  marksheetPattern: string;
};

const nonNeg = (v: unknown, d: number) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : d);

export async function getExamConfig(): Promise<ExamConfig> {
  const [att, dues, tol, win, supp, head, pattern, clin, clinPct] = await Promise.all([
    getSetting<boolean>("exams.hall_ticket_block_on_attendance", true),
    getSetting<boolean>("exams.hall_ticket_block_on_dues", true),
    getSetting<number>("exams.hall_ticket_dues_tolerance", 0),
    getSetting<number>("exams.reevaluation_window_days", 15),
    getSetting<number>("exams.supplementary_fee_per_paper", 500),
    getSetting<string>("exams.fee_head", "Examination Fee"),
    getSetting<string>("numbering.marksheet_no_pattern", "MS-{YEAR}-{SEQ5}"),
    getSetting<boolean>("exams.hall_ticket_block_on_clinical_hours", true),
    getSetting<number>("exams.hall_ticket_clinical_hours_min_percent", 80),
  ]);
  return {
    blockOnAttendance: att !== false,
    blockOnDues: dues !== false,
    duesTolerance: nonNeg(tol, 0),
    blockOnClinicalHours: clin !== false,
    clinicalHoursMinPercent: Math.min(100, nonNeg(clinPct, 80)),
    reevaluationWindowDays: Math.floor(nonNeg(win, 15)),
    supplementaryFeePerPaper: nonNeg(supp, 500),
    feeHeadName: String(head || "Examination Fee"),
    marksheetPattern: String(pattern || "MS-{YEAR}-{SEQ5}"),
  };
}

export type ReevaluationTypeOption = { valueId: number; code: string; label: string; fee: number };

export async function getReevaluationTypes(): Promise<ReevaluationTypeOption[]> {
  const rows = await getMaster("reevaluation_type");
  return rows.map((r) => ({
    valueId: r.valueId,
    code: r.code,
    label: r.label,
    fee: nonNeg((r.extra as Record<string, unknown> | null)?.fee, 0),
  }));
}

// ---- Exams -------------------------------------------------------------------

export type ExamHeader = {
  examId: number;
  name: string;
  kind: ExamKind;
  status: string;
  batchId: number;
  batchName: string;
  programmeId: number;
  programmeName: string;
  ayId: number;
  ayLabel: string;
  yearNo: number | null;
  examTypeId: number;
  examTypeName: string;
  parentExamId: number | null;
  startDate: string | null;
  endDate: string | null;
  publishedOn: string | null;
  remarks: string | null;
  updatedAt: string;
  noClasses: boolean;
  /** The college gives a hall ticket for it. */
  hallTickets: boolean;
  /** Who enters the marks: the subject teachers, or the exam office (a university or board exam). */
  marksBy: MarksBy;
};

const headerCols = {
  examId: exam.examId,
  name: exam.name,
  kind: exam.kind,
  status: exam.status,
  batchId: exam.batchId,
  batchName: batch.name,
  programmeId: batch.programmeId,
  programmeName: programme.name,
  ayId: exam.ayId,
  ayLabel: academicYear.label,
  yearNo: exam.yearNo,
  examTypeId: exam.examTypeId,
  examTypeName: examType.name,
  parentExamId: exam.parentExamId,
  startDate: exam.startDate,
  endDate: exam.endDate,
  publishedOn: exam.publishedOn,
  remarks: exam.remarks,
  updatedAt: exam.updatedAt,
  noClasses: examOption.noClasses,
  hallTicket: examOption.hallTicket,
  marksBy: examOption.marksBy,
};

function headerQuery(runner: Runner) {
  return runner
    .select(headerCols)
    .from(exam)
    .innerJoin(batch, eq(exam.batchId, batch.batchId))
    .innerJoin(programme, eq(batch.programmeId, programme.programmeId))
    .innerJoin(academicYear, eq(exam.ayId, academicYear.ayId))
    .innerJoin(examType, eq(exam.examTypeId, examType.examTypeId))
    .leftJoin(examOption, eq(examOption.examId, exam.examId));
}

function asHeader(r: Record<string, unknown>): ExamHeader {
  const { hallTicket, ...x } = r as Record<string, unknown> & { hallTicket: number | null };
  return {
    ...(x as unknown as ExamHeader),
    noClasses: x.noClasses === 1,
    hallTickets: hasHallTickets({ kind: x.kind as string, hallTicket }),
    marksBy: (x.marksBy as MarksBy | null) ?? "teachers",
  };
}

export async function getExamHeader(examId: number, runner: Runner = db): Promise<ExamHeader | null> {
  const rows = await orNone(headerQuery(runner).where(eq(exam.examId, examId)).limit(1));
  return rows[0] ? asHeader(rows[0]) : null;
}

export type ExamListRow = ExamHeader & { papers: number; lockedPapers: number };

/** All exams, the latest first; drafts only for those who prepare them. */
export async function listExams(p: { drafts: boolean }): Promise<ExamListRow[]> {
  const rows = await orNone(
    headerQuery(db)
      .where(p.drafts ? undefined : ne(exam.status, "draft"))
      .orderBy(desc(exam.startDate), desc(exam.examId)),
  );
  if (rows.length === 0) return [];
  const counts = await db
    .select({
      examId: examSchedule.examId,
      papers: sql<number>`COUNT(*)`,
      locked: sql<number>`SUM(${examSchedule.marksLockedAt} IS NOT NULL)`,
    })
    .from(examSchedule)
    .where(and(inArray(examSchedule.examId, rows.map((r) => r.examId)), eq(examSchedule.isActive, 1)))
    .groupBy(examSchedule.examId);
  const byExam = new Map(counts.map((c) => [c.examId, c]));
  return rows.map((r) => ({
    ...asHeader(r),
    papers: Number(byExam.get(r.examId)?.papers ?? 0),
    lockedPapers: Number(byExam.get(r.examId)?.locked ?? 0),
  }));
}

/** Exams with every paper's marks in and the results not out yet. */
export async function countResultsToPublish(): Promise<number> {
  const rows = await db
    .select({ examId: exam.examId })
    .from(exam)
    .innerJoin(examSchedule, and(eq(examSchedule.examId, exam.examId), eq(examSchedule.isActive, 1)))
    .where(inArray(exam.status, ["scheduled", "ongoing"]))
    .groupBy(exam.examId)
    .having(sql`SUM(${examSchedule.marksLockedAt} IS NULL) = 0`);
  return rows.length;
}

// ---- Papers ------------------------------------------------------------------

export type ExamPaper = {
  scheduleId: number;
  examId: number;
  offeringId: number;
  /** Null: not in the Curriculum, so it doesn't count in the year result. */
  componentId: number | null;
  examTypeId: number | null;
  /** The marks are the total with this internal part. */
  internalPart: InternalPart | null;
  courseId: number;
  courseCode: string;
  courseTitle: string;
  componentLabel: string;
  maxMarks: number;
  passMarks: number;
  examDate: string | null;
  startTime: string | null;
  durationMin: number;
  isActive: boolean;
  lockedAt: string | null;
  entered: number;
};

/** The type of a paper: its own, or that of its part of the Curriculum. */
export const paperTypeId = sql`coalesce(${examSchedule.examTypeId}, ${assessmentComponent.examTypeId})`;

async function loadPapers(runner: Runner, where: ReturnType<typeof and>): Promise<ExamPaper[]> {
  const rows = await runner
    .select({
      scheduleId: examSchedule.scheduleId,
      examId: examSchedule.examId,
      offeringId: examSchedule.offeringId,
      componentId: examSchedule.componentId,
      examTypeId: examType.examTypeId,
      courseId: course.courseId,
      courseCode: course.code,
      courseTitle: course.title,
      componentLabel: examType.name,
      maxMarks: examSchedule.maxMarks,
      passMarks: examSchedule.passMarks,
      examDate: examSchedule.examDate,
      startTime: examSchedule.startTime,
      durationMin: examSchedule.durationMin,
      isActive: examSchedule.isActive,
      lockedAt: examSchedule.marksLockedAt,
      sortOrder: curriculumCourse.sortOrder,
      compSort: assessmentComponent.sortOrder,
    })
    .from(examSchedule)
    .innerJoin(courseOffering, eq(examSchedule.offeringId, courseOffering.offeringId))
    .innerJoin(curriculumCourse, eq(courseOffering.ccId, curriculumCourse.ccId))
    .innerJoin(course, eq(curriculumCourse.courseId, course.courseId))
    .leftJoin(assessmentComponent, eq(examSchedule.componentId, assessmentComponent.componentId))
    .leftJoin(examType, eq(examType.examTypeId, paperTypeId))
    .where(where)
    .orderBy(asc(curriculumCourse.sortOrder), asc(course.code), asc(assessmentComponent.sortOrder), asc(examType.examTypeId));
  if (rows.length === 0) return [];
  const counts = await runner
    .select({ scheduleId: mark.scheduleId, entered: sql<number>`COUNT(*)` })
    .from(mark)
    .where(
      and(
        inArray(mark.scheduleId, rows.map((r) => r.scheduleId)),
        or(isNotNull(mark.marksObtained), eq(mark.isAbsent, 1)),
      ),
    )
    .groupBy(mark.scheduleId);
  const entered = new Map(counts.map((c) => [c.scheduleId, Number(c.entered)]));
  const internal = await internalPartsOfPapers(runner, rows.map((r) => r.scheduleId));
  return rows.map((r) => ({
    scheduleId: r.scheduleId,
    examId: r.examId,
    offeringId: r.offeringId,
    componentId: r.componentId,
    examTypeId: r.examTypeId,
    internalPart: internal.get(r.scheduleId) ?? null,
    courseId: r.courseId,
    courseCode: r.courseCode,
    courseTitle: r.courseTitle,
    componentLabel: r.componentLabel ?? "Paper",
    maxMarks: r.maxMarks,
    passMarks: r.passMarks,
    examDate: r.examDate,
    startTime: r.startTime ? String(r.startTime).slice(0, 5) : null,
    durationMin: r.durationMin,
    isActive: r.isActive === 1,
    lockedAt: r.lockedAt,
    entered: entered.get(r.scheduleId) ?? 0,
  }));
}

export async function getExamPapers(examId: number, options: { includeInactive?: boolean; exec?: Runner } = {}): Promise<ExamPaper[]> {
  return loadPapers(
    options.exec ?? db,
    and(eq(examSchedule.examId, examId), options.includeInactive ? undefined : eq(examSchedule.isActive, 1)),
  );
}

export async function getPaper(scheduleId: number): Promise<ExamPaper | null> {
  const rows = await loadPapers(db, and(eq(examSchedule.scheduleId, scheduleId)));
  return rows[0] ?? null;
}

/** Whether "No classes during this exam" is ticked. */
export async function examStopsClasses(examId: number, runner: Runner = db): Promise<boolean> {
  const [x] = await orNone(
    runner.select({ noClasses: examOption.noClasses }).from(examOption).where(eq(examOption.examId, examId)).limit(1),
  );
  return x?.noClasses === 1;
}

export async function changeExamStatus(input: {
  examId: number;
  to: string;
  reason: string | null;
  canManage: boolean;
  canUnpublish: boolean;
  actorUserId: number;
}): Promise<{ from: string }> {
  return withTransaction(async (tx) => {
    const cur = await tx.select().from(exam).where(eq(exam.examId, input.examId)).limit(1).for("update");
    const e = cur[0];
    if (!e) throw new ExamError("Exam not found.");
    // Withdrawing published results is a results decision; other changes are exam management.
    if (e.status === "published" ? !input.canUnpublish : !input.canManage) {
      throw new ExamError("You do not have permission to make this change.");
    }
    const why = examStatusChangeError(e.status, input.to, input.reason);
    if (why) throw new ExamError(why);
    if (input.to === "cancelled" && e.kind === "supplementary") {
      const regs = await tx
        .select({ c: sql<number>`COUNT(*)` })
        .from(supplementaryRegistration)
        .innerJoin(examSchedule, eq(supplementaryRegistration.scheduleId, examSchedule.scheduleId))
        .where(and(eq(examSchedule.examId, e.examId), eq(supplementaryRegistration.status, "registered")));
      if (Number(regs[0]?.c ?? 0) > 0) {
        throw new ExamError("Students are registered (and billed) for this supplementary exam, so it cannot be cancelled.");
      }
    }
    if (e.status === "cancelled" && e.kind === "supplementary" && e.parentExamId) {
      const [other] = await tx
        .select({ examId: exam.examId })
        .from(exam)
        .where(and(eq(exam.parentExamId, e.parentExamId), inArray(exam.status, ["draft", "scheduled", "ongoing"])))
        .limit(1);
      if (other) throw new ExamError("Another supplementary exam was made in its place, so it stays cancelled.");
    }
    await tx
      .update(exam)
      .set({
        status: input.to,
        ...(e.status === "published" ? { publishedOn: null, publishedBy: null } : {}),
        updatedAt: utcNowSql(),
      })
      .where(eq(exam.examId, e.examId));
    await recordAudit(
      {
        userId: input.actorUserId,
        action: e.status === "published" ? "exams.exam.unpublish" : "exams.exam.status",
        entityName: "exam",
        entityId: e.examId,
        oldValue: { status: e.status, publishedOn: e.publishedOn },
        newValue: { status: input.to, reason: input.reason?.trim() || null },
      },
      tx,
    );
    return { from: e.status };
  });
}

// ---- Rosters and mark entry -------------------------------------------------------

export type RosterStudent = {
  enrollmentId: number;
  studentId: number;
  name: string;
  admissionNo: string;
  rollNo: string | null;
};

type ExamScope = { examId: number; kind: string; batchId: number; ayId: number; yearNo: number | null };

const rosterCols = {
  enrollmentId: enrollment.enrollmentId,
  studentId: student.studentId,
  name: student.name,
  admissionNo: student.admissionNo,
  rollNo: enrollment.rollNo,
};

const byRoll = (a: Pick<RosterStudent, "rollNo" | "name">, b: Pick<RosterStudent, "rollNo" | "name">) =>
  (a.rollNo ?? "￿").localeCompare(b.rollNo ?? "￿", "en", { numeric: true }) || a.name.localeCompare(b.name);

/**
 * Who sits a paper (or the whole exam): the batch's enrollments for the exam's
 * academic year and programme year, plus anyone who already has marks on it.
 * A supplementary exam's roster is only the students registered for it.
 */
export async function examRoster(runner: Runner, e: ExamScope, scheduleIds: number[]): Promise<RosterStudent[]> {
  if (scheduleIds.length === 0) return [];
  const out = new Map<number, RosterStudent>();
  if (e.kind === "supplementary") {
    const regs = await runner
      .select(rosterCols)
      .from(supplementaryRegistration)
      .innerJoin(enrollment, eq(supplementaryRegistration.enrollmentId, enrollment.enrollmentId))
      .innerJoin(student, eq(enrollment.studentId, student.studentId))
      .where(and(inArray(supplementaryRegistration.scheduleId, scheduleIds), eq(supplementaryRegistration.status, "registered")));
    for (const r of regs) out.set(r.enrollmentId, r);
  } else {
    const conds = [
      eq(enrollment.batchId, e.batchId),
      eq(enrollment.ayId, e.ayId),
      inArray(enrollment.status, ROSTER_STATUSES),
    ];
    if (e.yearNo) conds.push(eq(enrollment.yearNo, e.yearNo));
    const rows = await runner.select(rosterCols).from(enrollment).innerJoin(student, eq(enrollment.studentId, student.studentId)).where(and(...conds));
    for (const r of rows) out.set(r.enrollmentId, r);
  }
  const withMarks = await runner
    .select(rosterCols)
    .from(mark)
    .innerJoin(enrollment, eq(mark.enrollmentId, enrollment.enrollmentId))
    .innerJoin(student, eq(enrollment.studentId, student.studentId))
    .where(inArray(mark.scheduleId, scheduleIds));
  for (const r of withMarks) out.set(r.enrollmentId, r);
  return [...out.values()].sort(byRoll);
}

/** Whether a user may enter marks for a paper: exam-cell managers always, teachers for their own offerings. */
export async function canUserEnterPaper(
  userId: number,
  scheduleId: number,
  perms: { manage: boolean; enter: boolean },
): Promise<boolean> {
  if (perms.manage) return true;
  if (!perms.enter) return false;
  const st = await db.select({ staffId: staff.staffId }).from(staff).where(eq(staff.userId, userId)).limit(1);
  const staffId = st[0]?.staffId;
  if (!staffId) return false;
  const rows = await db
    .select({
      offeringId: courseOffering.offeringId,
      coordinator: courseOffering.coordinatorStaffId,
      status: exam.status,
      marksBy: examOption.marksBy,
    })
    .from(examSchedule)
    .innerJoin(exam, eq(examSchedule.examId, exam.examId))
    .leftJoin(examOption, eq(examOption.examId, exam.examId))
    .innerJoin(courseOffering, eq(examSchedule.offeringId, courseOffering.offeringId))
    .where(eq(examSchedule.scheduleId, scheduleId))
    .limit(1);
  if (!rows[0] || rows[0].status === "draft" || rows[0].marksBy === "office") return false;
  if (rows[0].coordinator === staffId) return true;
  const fac = await db
    .select({ staffId: offeringFaculty.staffId })
    .from(offeringFaculty)
    .where(and(eq(offeringFaculty.offeringId, rows[0].offeringId), eq(offeringFaculty.staffId, staffId), eq(offeringFaculty.isActive, 1)))
    .limit(1);
  return Boolean(fac[0]);
}

export type MarkSheetRow = RosterStudent & {
  /** What this student has to reach. */
  passMarks: number;
  /** False for a final/supplementary student whose hall ticket is held back or was never generated. */
  permitted: boolean;
  ticketNote: string | null;
  markId: number | null;
  marks: number | null;
  absent: boolean;
  remarks: string | null;
  outcome: PaperOutcome;
  enteredOn: string | null;
};

export async function getMarkSheet(scheduleId: number): Promise<{
  header: ExamHeader;
  paper: ExamPaper;
  rows: MarkSheetRow[];
  blockReason: string | null;
} | null> {
  const paper = await getPaper(scheduleId);
  if (!paper) return null;
  const header = await getExamHeader(paper.examId);
  if (!header) return null;
  const roster = await examRoster(db, header, [scheduleId]);
  const marks = await db.select().from(mark).where(eq(mark.scheduleId, scheduleId));
  const byEnr = new Map(marks.map((m) => [m.enrollmentId, m]));
  const states = header.hallTickets ? await ticketStates(db, header.examId, roster.map((r) => r.enrollmentId)) : null;
  const passPct = await passPercentOf(db, [header.examId], roster.map((r) => r.enrollmentId));
  const rows = roster.map((r) => {
    const m = byEnr.get(r.enrollmentId);
    const sits = sitsWithTicket({ hallTickets: states !== null, ticket: states?.get(r.enrollmentId) ?? "issued" });
    const pm: PaperMark = {
      marks: n(m?.marksObtained),
      absent: m?.isAbsent === 1,
      maxMarks: paper.maxMarks,
      passMarks: passMarksFor(paper, passPct(header.examId, r.enrollmentId)),
    };
    return {
      ...r,
      passMarks: pm.passMarks,
      permitted: sits.permitted,
      ticketNote: sits.permitted ? null : sits.reason,
      markId: m?.markId ?? null,
      marks: pm.marks,
      absent: pm.absent,
      remarks: m?.remarks ?? null,
      outcome: paperOutcome(pm),
      enteredOn: m?.enteredOn ?? null,
    };
  });
  return {
    header,
    paper,
    rows,
    blockReason: markEntryBlockReason({
      examStatus: header.status,
      examDate: paper.examDate,
      today: todayKolkataIso(),
      paperLocked: paper.lockedAt != null,
      paperActive: paper.isActive,
    }),
  };
}

/** A mark that was changed. `was` is what the person saw before, so nobody overwrites what a colleague typed meanwhile. */
export type MarkChange = { enrollmentId: number; mark: string; note: string; was: string };

type MarksToSave = { scheduleId: number; entries: MarkChange[]; actorUserId: number };

export async function saveMarks(input: MarksToSave): Promise<{ changed: number; examId: number }> {
  return withTransaction((tx) => saveMarksIn(tx, input));
}

/** Saves the marks of one paper as a part of something bigger. */
export async function saveMarksIn(tx: Tx, input: MarksToSave): Promise<{ changed: number; examId: number }> {
  const st = await tx.select({ staffId: staff.staffId }).from(staff).where(eq(staff.userId, input.actorUserId)).limit(1);
  const staffId = st[0]?.staffId ?? null;
  const ps = await tx.select().from(examSchedule).where(eq(examSchedule.scheduleId, input.scheduleId)).limit(1).for("update");
  const p = ps[0];
  if (!p) throw new ExamError("Paper not found.");
  const ex = await tx.select().from(exam).where(eq(exam.examId, p.examId)).limit(1);
  const e = ex[0];
  const block = markEntryBlockReason({
    examStatus: e.status,
    examDate: p.examDate,
    today: todayKolkataIso(),
    paperLocked: p.marksLockedAt != null,
    paperActive: p.isActive === 1,
  });
  if (block) throw new ExamError(block);

  const roster = await examRoster(tx, e, [p.scheduleId]);
  const names = new Map(roster.map((r) => [r.enrollmentId, r.rollNo ?? r.name]));
  const existing = await tx.select().from(mark).where(eq(mark.scheduleId, p.scheduleId)).for("update");
  const byEnr = new Map(existing.map((m) => [m.enrollmentId, m]));
  const states = (await usesTickets(tx, e)) ? await ticketStates(tx, e.examId, roster.map((r) => r.enrollmentId)) : null;

  const errors: string[] = [];
  const writes: { enrollmentId: number; marks: number | null; absent: boolean; remarks: string | null }[] = [];
  for (const entry of input.entries) {
    if (!names.has(entry.enrollmentId)) {
      errors.push("A student does not write this paper any more. Reload the page.");
      continue;
    }
    const parsed = parseMarkEntry({ raw: entry.mark, absent: false }, p.maxMarks);
    if (parsed.kind === "error") {
      errors.push(`${names.get(entry.enrollmentId)}: ${parsed.message}`);
      continue;
    }
    const before = byEnr.get(entry.enrollmentId);
    const now = markText({ marks: n(before?.marksObtained), absent: before?.isAbsent === 1 });
    if (!sameMark(now, entry.was)) {
      errors.push(`${names.get(entry.enrollmentId)}: somebody else ${now ? `entered ${now}` : "removed the mark"} meanwhile. Check yours and save again.`);
      continue;
    }
    // A student without an issued hall ticket did not sit: no new or changed marks or absence. Clearing old
    // marks is allowed, and marks left as they were pass through so the rest of the sheet can still be saved
    // (submitting and publishing refuse them until they are cleared or the ticket is issued).
    const sits = sitsWithTicket({ hallTickets: states !== null, ticket: states?.get(entry.enrollmentId) ?? "issued" });
    if (!sits.permitted && parsed.kind !== "blank") {
      const cur = byEnr.get(entry.enrollmentId);
      const unchanged =
        cur != null &&
        (parsed.kind === "absent" ? cur.isAbsent === 1 : cur.isAbsent !== 1 && n(cur.marksObtained) === parsed.marks);
      if (!unchanged) {
        errors.push(`${names.get(entry.enrollmentId)}: ${sits.reason}`);
        continue;
      }
    }
    writes.push({
      enrollmentId: entry.enrollmentId,
      marks: parsed.kind === "marks" ? parsed.marks : null,
      absent: parsed.kind === "absent",
      remarks: entry.note.trim().slice(0, 255) || null,
    });
  }
  if (errors.length) {
    throw new ExamError(`Nothing was saved. ${errors.slice(0, 4).join(" ")}${errors.length > 4 ? ` (+${errors.length - 4} more)` : ""}`);
  }

  const changes: { enrollmentId: number; old: unknown; new: unknown }[] = [];
  for (const w of writes) {
    const cur = byEnr.get(w.enrollmentId);
    const curMarks = n(cur?.marksObtained);
    const curAbsent = cur?.isAbsent === 1;
    const curRemarks = cur?.remarks ?? null;
    if (!cur && w.marks == null && !w.absent && !w.remarks) continue;
    if (cur && curMarks === w.marks && curAbsent === w.absent && curRemarks === w.remarks) continue;
    const values = {
      marksObtained: markStr(w.marks),
      isAbsent: w.absent ? 1 : 0,
      remarks: w.remarks,
      enteredBy: staffId,
      enteredByUser: input.actorUserId,
    };
    if (cur) {
      await tx.update(mark).set({ ...values, updatedAt: utcNowSql() }).where(eq(mark.markId, cur.markId));
    } else {
      await tx.insert(mark).values({ scheduleId: p.scheduleId, enrollmentId: w.enrollmentId, ...values });
    }
    changes.push({
      enrollmentId: w.enrollmentId,
      old: cur ? { marks: curMarks, absent: curAbsent } : null,
      new: { marks: w.marks, absent: w.absent },
    });
  }
  if (changes.length) {
    await recordAudit(
      {
        userId: input.actorUserId,
        action: "exams.marks.save",
        entityName: "exam_schedule",
        entityId: p.scheduleId,
        newValue: { changed: changes.length, changes: changes.slice(0, 200) },
      },
      tx,
    );
  }
  return { changed: changes.length, examId: p.examId };
}

/** Submits the marks of a paper: from then on only the exam office can open them again. */
export async function lockPaper(input: { scheduleId: number; actorUserId: number }): Promise<number> {
  return withTransaction(async (tx) => {
    const ps = await tx.select().from(examSchedule).where(eq(examSchedule.scheduleId, input.scheduleId)).limit(1).for("update");
    const p = ps[0];
    if (!p) throw new ExamError("Paper not found.");
    const e = (await tx.select().from(exam).where(eq(exam.examId, p.examId)).limit(1))[0];
    const block = markEntryBlockReason({
      examStatus: e.status,
      examDate: p.examDate,
      today: todayKolkataIso(),
      paperLocked: p.marksLockedAt != null,
      paperActive: p.isActive === 1,
    });
    if (block) throw new ExamError(block);
    const allRoster = await examRoster(tx, e, [p.scheduleId]);
    if (allRoster.length === 0) throw new ExamError("No students write this paper.");
    const marks = await tx.select().from(mark).where(eq(mark.scheduleId, p.scheduleId));
    const done = new Set(marks.filter((m) => m.isAbsent === 1 || m.marksObtained != null).map((m) => m.enrollmentId));
    // Final / supplementary: only students with an issued hall ticket need marks; the others must have none.
    const states = (await usesTickets(tx, e)) ? await ticketStates(tx, e.examId, allRoster.map((r) => r.enrollmentId)) : null;
    const label = (r: RosterStudent) => r.rollNo ?? r.name;
    if (states) {
      const gate = uncheckedTicketsError({
        hallTickets: true,
        unchecked: allRoster.filter((r) => states.get(r.enrollmentId) === "none").map(label),
        action: "lock",
      });
      if (gate) throw new ExamError(gate);
      const stray = allRoster.filter((r) => states.get(r.enrollmentId) !== "issued" && done.has(r.enrollmentId));
      if (stray.length) {
        throw new ExamError(
          `${stray.map(label).slice(0, 5).join(", ")} ${stray.length === 1 ? "has" : "have"} marks but no issued hall ticket. Clear those marks, or issue the hall ticket first.`,
        );
      }
    }
    // When every ticket is held back there is nothing to enter; the paper can still be locked.
    const roster = states ? allRoster.filter((r) => states.get(r.enrollmentId) === "issued") : allRoster;
    const missing = roster.filter((r) => !done.has(r.enrollmentId));
    if (missing.length) {
      throw new ExamError(
        `${missing.length} student${missing.length === 1 ? " has" : "s have"} no marks yet (${missing
          .slice(0, 5)
          .map((m) => m.rollNo ?? m.name)
          .join(", ")}${missing.length > 5 ? ", …" : ""}). Enter marks or mark them absent first.`,
      );
    }
    await tx
      .update(examSchedule)
      .set({ marksLockedAt: utcNowSql(), marksLockedBy: input.actorUserId, updatedAt: utcNowSql() })
      .where(eq(examSchedule.scheduleId, p.scheduleId));
    await tx.update(mark).set({ isLocked: 1 }).where(eq(mark.scheduleId, p.scheduleId));
    await recordAudit(
      { userId: input.actorUserId, action: "exams.paper.lock", entityName: "exam_schedule", entityId: p.scheduleId, newValue: { students: roster.length } },
      tx,
    );
    return p.examId;
  });
}

export async function unlockPaper(input: { scheduleId: number; reason: string; actorUserId: number }): Promise<number> {
  if (input.reason.trim().length < 5) throw new ExamError("Say what has to be corrected.");
  return withTransaction(async (tx) => {
    const ps = await tx.select().from(examSchedule).where(eq(examSchedule.scheduleId, input.scheduleId)).limit(1).for("update");
    const p = ps[0];
    if (!p) throw new ExamError("Paper not found.");
    if (!p.marksLockedAt) throw new ExamError("The marks are not submitted.");
    const e = (await tx.select({ status: exam.status }).from(exam).where(eq(exam.examId, p.examId)).limit(1))[0];
    if (e.status === "published") throw new ExamError("The results are published. Withdraw them first.");
    if (e.status === "cancelled") throw new ExamError("The exam is cancelled.");
    await tx
      .update(examSchedule)
      .set({ marksLockedAt: null, marksLockedBy: null, updatedAt: utcNowSql() })
      .where(eq(examSchedule.scheduleId, p.scheduleId));
    await tx.update(mark).set({ isLocked: 0 }).where(eq(mark.scheduleId, p.scheduleId));
    await recordAudit(
      {
        userId: input.actorUserId,
        action: "exams.paper.unlock",
        entityName: "exam_schedule",
        entityId: p.scheduleId,
        oldValue: { lockedAt: p.marksLockedAt, lockedBy: p.marksLockedBy },
        newValue: { reason: input.reason.trim() },
      },
      tx,
    );
    return p.examId;
  });
}

export type MyPaperRow = ExamPaper & {
  examName: string;
  batchName: string;
  roster: number;
  /** Marks to type now; not yet, because the paper is still to come; or submitted. */
  state: "open" | "coming" | "done";
};

/** Papers of the subjects a staff member teaches or coordinates whose marks they enter. */
export async function listMyPapers(userId: number): Promise<MyPaperRow[]> {
  const { papers, headers } = await myPapers(userId);
  const today = todayKolkataIso();
  // The class of an exam is the same for each paper; only a supplementary paper has its own students.
  const classOf = new Map<number, number>();
  const out: MyPaperRow[] = [];
  for (const p of papers) {
    const h = headers.get(p.examId)!;
    let roster = h.kind === "supplementary" ? undefined : classOf.get(h.examId);
    if (roster === undefined) {
      roster = (await examRoster(db, h, [p.scheduleId])).length;
      classOf.set(h.examId, roster);
    }
    const done = p.lockedAt !== null || h.status === "published";
    out.push({
      ...p,
      examName: h.name,
      batchName: h.batchName,
      roster,
      state: done ? "done" : p.examDate !== null && p.examDate > today ? "coming" : "open",
    });
  }
  return out.sort(inOrder);
}

/** What waits in the exam office: exams still in draft, and papers that are over without submitted marks. */
export async function countExamWork(today: string): Promise<{ drafts: number; unmarked: number }> {
  const [[d], [m]] = await Promise.all([
    db.select({ n: sql<number>`COUNT(*)` }).from(exam).where(eq(exam.status, "draft")),
    db
      .select({ n: sql<number>`COUNT(*)` })
      .from(examSchedule)
      .innerJoin(exam, eq(examSchedule.examId, exam.examId))
      .where(
        and(
          inArray(exam.status, ["scheduled", "ongoing"]),
          eq(examSchedule.isActive, 1),
          isNull(examSchedule.marksLockedAt),
          sql`${examSchedule.examDate} < ${today}`,
        ),
      ),
  ]);
  return { drafts: Number(d.n), unmarked: Number(m.n) };
}

/** How many papers wait for this teacher's marks. */
export async function countMarksToEnter(userId: number): Promise<number> {
  const { papers, headers } = await myPapers(userId);
  return marksLate(papers.filter((p) => headers.get(p.examId)!.status !== "published"), todayKolkataIso()).length;
}

async function myPapers(userId: number): Promise<{ papers: ExamPaper[]; headers: Map<number, ExamHeader> }> {
  const none = { papers: [], headers: new Map<number, ExamHeader>() };
  const st = await db.select({ staffId: staff.staffId }).from(staff).where(eq(staff.userId, userId)).limit(1);
  const staffId = st[0]?.staffId;
  if (!staffId) return none;
  const [fac, coord] = await Promise.all([
    db.select({ offeringId: offeringFaculty.offeringId }).from(offeringFaculty).where(and(eq(offeringFaculty.staffId, staffId), eq(offeringFaculty.isActive, 1))),
    db.select({ offeringId: courseOffering.offeringId }).from(courseOffering).where(eq(courseOffering.coordinatorStaffId, staffId)),
  ]);
  const offeringIds = [...new Set([...fac, ...coord].map((r) => r.offeringId))];
  if (offeringIds.length === 0) return none;
  const exams = await orNone(
    headerQuery(db)
      .innerJoin(examSchedule, eq(examSchedule.examId, exam.examId))
      .where(
        and(
          inArray(examSchedule.offeringId, offeringIds),
          notInArray(exam.status, [...EXAM_NOT_ON]),
          eq(examSchedule.isActive, 1),
          or(isNull(examOption.marksBy), ne(examOption.marksBy, "office")),
        ),
      ),
  );
  const headers = new Map(exams.map((r) => [r.examId, asHeader(r)]));
  if (headers.size === 0) return none;
  const papers = await loadPapers(
    db,
    and(inArray(examSchedule.examId, [...headers.keys()]), inArray(examSchedule.offeringId, offeringIds), eq(examSchedule.isActive, 1)),
  );
  return { papers, headers };
}

// ---- Results -----------------------------------------------------------------

type ExamRow = typeof exam.$inferSelect;

export type ResultTally = { pass: number; fail: number; absent: number; not_permitted: number };

type Bands = Awaited<ReturnType<typeof getGradeScale>>["items"];
type CalculatedResult = {
  enrollmentId: number;
  status: ResultStatus;
  total: number;
  max: number;
  pct: number;
  grade: Bands[number] | null;
  failedPapers: number;
  /** Papers without marks yet: until there are none, the rest is not final. */
  pendingPapers: number;
};

/** The results as the marks stand now, for the given enrollments or the whole roster. Nothing is stored. */
async function calculateResults(runner: Runner, e: ExamScope, onlyEnrollments: number[] | null, bands: Bands): Promise<CalculatedResult[]> {
  const papers = await runner.select().from(examSchedule).where(and(eq(examSchedule.examId, e.examId), eq(examSchedule.isActive, 1)));
  const scheduleIds = papers.map((p) => p.scheduleId);
  const roster = onlyEnrollments ?? (await examRoster(runner, e, scheduleIds)).map((r) => r.enrollmentId);
  if (roster.length === 0 || scheduleIds.length === 0) return [];
  // A student whose hall ticket was not issued did not sit the exam.
  const states = (await usesTickets(runner, e)) ? await ticketStates(runner, e.examId, roster) : null;
  const [marks, regs] = await Promise.all([
    runner.select().from(mark).where(and(inArray(mark.scheduleId, scheduleIds), inArray(mark.enrollmentId, roster))),
    e.kind === "supplementary"
      ? runner
          .select({ enrollmentId: supplementaryRegistration.enrollmentId, scheduleId: supplementaryRegistration.scheduleId })
          .from(supplementaryRegistration)
          .where(and(inArray(supplementaryRegistration.scheduleId, scheduleIds), eq(supplementaryRegistration.status, "registered")))
      : Promise.resolve([]),
  ]);
  const passPct = await passPercentOf(runner, [e.examId], roster);
  const markBy = new Map(marks.map((m) => [`${m.enrollmentId}:${m.scheduleId}`, m]));
  const regSet = new Set(regs.map((r) => `${r.enrollmentId}:${r.scheduleId}`));
  return roster.flatMap((enrollmentId): CalculatedResult[] => {
    const sat = papers.filter((p) =>
      e.kind === "supplementary" ? regSet.has(`${enrollmentId}:${p.scheduleId}`) || markBy.has(`${enrollmentId}:${p.scheduleId}`) : true,
    );
    if (sat.length === 0) return [];
    if (states && states.get(enrollmentId) !== "issued") {
      const max = sat.reduce((sum, p) => sum + p.maxMarks, 0);
      return [{ enrollmentId, status: "not_permitted", total: 0, max, pct: 0, grade: null, failedPapers: sat.length, pendingPapers: 0 }];
    }
    const calc = computeExamResult(
      sat.map((p) => {
        const m = markBy.get(`${enrollmentId}:${p.scheduleId}`);
        return { marks: n(m?.marksObtained), absent: m?.isAbsent === 1, maxMarks: p.maxMarks, passMarks: passMarksFor(p, passPct(e.examId, enrollmentId)) };
      }),
      bands,
    );
    return [{ enrollmentId, ...calc }];
  });
}

/** Compute and store results for the given enrollments (or the whole roster). */
async function storeResults(tx: Tx, e: ExamRow, onlyEnrollments: number[] | null, bands: Bands, publishedOn: string): Promise<ResultTally> {
  const tally: ResultTally = { pass: 0, fail: 0, absent: 0, not_permitted: 0 };
  const now = utcNowSql();
  for (const r of await calculateResults(tx, e, onlyEnrollments, bands)) {
    tally[r.status] += 1;
    const sat = r.status !== "not_permitted";
    const values = {
      gradeId: r.grade?.gradeId ?? null,
      totalMarks: sat ? r.total.toFixed(2) : null,
      maxMarks: r.max.toFixed(2),
      percentage: sat ? r.pct.toFixed(2) : null,
      status: r.status,
      failedPapers: Math.min(255, r.failedPapers),
      publishedOn,
      computedAt: now,
    };
    await tx
      .insert(result)
      .values({ examId: e.examId, enrollmentId: r.enrollmentId, ...values })
      .onDuplicateKeyUpdate({ set: { ...values, updatedAt: now } });
  }
  return tally;
}

/** Keeps with which pass marks a result is published. */
async function keepPassPercents(tx: Tx, examId: number): Promise<void> {
  const ids = (await tx.select({ id: result.enrollmentId }).from(result).where(eq(result.examId, examId))).map((r) => r.id);
  if (ids.length === 0) return;
  const pcts = await passPercents(tx, ids);
  try {
    await tx
      .insert(examPassMark)
      .values(ids.map((enrollmentId) => ({ examId, enrollmentId, passPct: pcts.get(enrollmentId)?.toFixed(2) ?? null })))
      .onDuplicateKeyUpdate({ set: { passPct: sql`values(pass_pct)` } });
  } catch (error) {
    // Before change 73 the rule as it stands counts.
    if (!isPendingMigration(error)) throw error;
  }
}

export type PublishOutcome = ResultTally & { emails: ExamEmailNotice };

export async function publishExam(input: { examId: number; actorUserId: number }): Promise<PublishOutcome> {
  const { items: bands } = await getGradeScale();
  if (bands.length === 0) throw new ExamError("Set up the grade scale (Curriculum → Grade scale) before publishing results.");
  const today = todayKolkataIso();
  const config = await getExamConfig();
  const out = await withTransaction(async (tx) => {
    const cur = await tx.select().from(exam).where(eq(exam.examId, input.examId)).limit(1).for("update");
    const e = cur[0];
    if (!e) throw new ExamError("Exam not found.");
    if (e.status !== "scheduled" && e.status !== "ongoing") throw new ExamError(`An exam that is ${e.status} cannot be published.`);
    const papers = await loadPapers(tx, and(eq(examSchedule.examId, e.examId), eq(examSchedule.isActive, 1)));
    if (papers.length === 0) throw new ExamError("The exam has no papers.");
    // A supplementary paper nobody registered for has no one to mark, so it need not be locked.
    const sat = new Set<number>();
    if (e.kind === "supplementary") {
      for (const p of papers) if ((await examRoster(tx, e, [p.scheduleId])).length > 0) sat.add(p.scheduleId);
      if (sat.size === 0) throw new ExamError("No student has registered for this supplementary exam.");
    }
    const open = papers.filter((p) => !p.lockedAt && (e.kind !== "supplementary" || sat.has(p.scheduleId)));
    if (open.length) {
      throw new ExamError(
        `Marks are still missing: ${open
          .slice(0, 4)
          .map((p) => `${p.courseCode} ${p.componentLabel}`)
          .join(", ")}${open.length > 4 ? ", …" : ""}.`,
      );
    }
    const unchecked = await uncheckedTicketNames(tx, e, papers.map((p) => p.scheduleId));
    const gate = uncheckedTicketsError({ hallTickets: true, unchecked, action: "publish" });
    if (gate) throw new ExamError(gate);
    if (await usesTickets(tx, e)) {
      // Tickets can change after a paper is locked (issued late, or held back on re-check while scheduled).
      const checked: { label: string; students: { name: string; ticket: HallTicketState; hasMark: boolean }[] }[] = [];
      for (const p of papers) {
        const roster = await examRoster(tx, e, [p.scheduleId]);
        if (roster.length === 0) continue;
        const [states, marks] = await Promise.all([
          ticketStates(tx, e.examId, roster.map((r) => r.enrollmentId)),
          tx.select({ enrollmentId: mark.enrollmentId, marks: mark.marksObtained, absent: mark.isAbsent }).from(mark).where(eq(mark.scheduleId, p.scheduleId)),
        ]);
        const done = new Set(marks.filter((m) => m.absent === 1 || m.marks != null).map((m) => m.enrollmentId));
        checked.push({
          label: `${p.courseCode} ${p.componentLabel}`,
          students: roster.map((r) => ({ name: r.rollNo ?? r.name, ticket: states.get(r.enrollmentId) ?? "none", hasMark: done.has(r.enrollmentId) })),
        });
      }
      const mismatch = lockedPaperTicketError(checked);
      if (mismatch) throw new ExamError(mismatch);
    }
    const tally = await storeResults(tx, e, null, bands, today);
    await keepPassPercents(tx, e.examId);
    if (tally.pass + tally.fail + tally.absent + tally.not_permitted === 0) throw new ExamError("No student has marks in this exam.");
    await tx
      .update(exam)
      .set({ status: "published", publishedOn: today, publishedBy: input.actorUserId, updatedAt: utcNowSql() })
      .where(eq(exam.examId, e.examId));
    await tx.update(mark).set({ isLocked: 1 }).where(inArray(mark.scheduleId, papers.map((p) => p.scheduleId)));
    await recordAudit(
      { userId: input.actorUserId, action: "exams.exam.publish", entityName: "exam", entityId: e.examId, oldValue: { status: e.status }, newValue: { publishedOn: today, ...tally } },
      tx,
    );
    const mail = await queueResultEmails(tx, e, { templateCode: EXAM_EMAILS.resultPublished, publishedOn: today, windowDays: config.reevaluationWindowDays });
    return { tally, mail };
  });
  await sendAfterCommit(out.mail.outboxIds);
  return { ...out.tally, emails: out.mail.notice };
}

export type ResultRow = RosterStudent & {
  /** Roll number the board gave for this exam. */
  examRoll: string | null;
  /** Null before the results are published. */
  resultId: number | null;
  /** Papers without marks yet. */
  pendingPapers: number;
  withheldReason: string | null;
  withheldAt: string | null;
  total: number;
  max: number;
  pct: number;
  grade: string | null;
  status: string;
  failedPapers: number;
  marksheetId: number | null;
  marksheetSerial: string | null;
  revisedOn: string | null;
  marks: Record<number, { marks: number | null; absent: boolean; passMarks: number; outcome: PaperOutcome }>;
};

export async function getExamResults(examId: number): Promise<ResultRow[]> {
  const rows = await db
    .select({
      resultId: result.resultId,
      ...rosterCols,
      total: result.totalMarks,
      max: result.maxMarks,
      pct: result.percentage,
      grade: gradeScale.grade,
      status: result.status,
      failedPapers: result.failedPapers,
      withheldReason: result.withheldReason,
      withheldAt: result.withheldAt,
      marksheetId: marksheet.marksheetId,
      marksheetSerial: marksheet.serialNo,
      revisedOn: marksheet.revisedOn,
    })
    .from(result)
    .innerJoin(enrollment, eq(result.enrollmentId, enrollment.enrollmentId))
    .innerJoin(student, eq(enrollment.studentId, student.studentId))
    .leftJoin(gradeScale, eq(result.gradeId, gradeScale.gradeId))
    .leftJoin(marksheet, eq(marksheet.resultId, result.resultId))
    .where(eq(result.examId, examId));
  if (rows.length === 0) return [];
  const papers = await db.select().from(examSchedule).where(and(eq(examSchedule.examId, examId), eq(examSchedule.isActive, 1)));
  const [marks, rolls] = await Promise.all([marksOf(papers), examRolls(examId)]);
  return rows
    .map((r) => ({
      ...r,
      examRoll: rolls.get(r.enrollmentId) ?? null,
      pendingPapers: 0,
      total: Number(r.total ?? 0),
      max: Number(r.max ?? 0),
      pct: Number(r.pct ?? 0),
      marks: marks.get(r.enrollmentId) ?? {},
    }))
    .sort((a, b) => (a.rollNo ?? "￿").localeCompare(b.rollNo ?? "￿", "en", { numeric: true }) || a.name.localeCompare(b.name));
}

/** The results as they would be published now, so the exam office sees them while the marks come in. */
export async function previewResults(examId: number): Promise<ResultRow[]> {
  const e = await getExamHeader(examId);
  if (!e) return [];
  const papers = await db.select().from(examSchedule).where(and(eq(examSchedule.examId, examId), eq(examSchedule.isActive, 1)));
  const ids = papers.map((p) => p.scheduleId);
  const [{ items: bands }, roster, marks, held, rolls] = await Promise.all([
    getGradeScale(),
    examRoster(db, e, ids),
    marksOf(papers),
    // Withdrawn results keep who was withheld.
    db.select({ enrollmentId: result.enrollmentId, at: result.withheldAt, reason: result.withheldReason }).from(result).where(eq(result.examId, examId)),
    examRolls(examId),
  ]);
  const people = new Map(roster.map((r) => [r.enrollmentId, r]));
  const heldBy = new Map(held.map((r) => [r.enrollmentId, r]));
  return (await calculateResults(db, e, null, bands)).map((r) => ({
    ...people.get(r.enrollmentId)!,
    examRoll: rolls.get(r.enrollmentId) ?? null,
    resultId: null,
    pendingPapers: r.pendingPapers,
    withheldReason: heldBy.get(r.enrollmentId)?.reason ?? null,
    withheldAt: heldBy.get(r.enrollmentId)?.at ?? null,
    total: r.total,
    max: r.max,
    pct: r.pct,
    grade: r.grade?.grade ?? null,
    status: r.status,
    failedPapers: r.failedPapers,
    marksheetId: null,
    marksheetSerial: null,
    revisedOn: null,
    marks: marks.get(r.enrollmentId) ?? {},
  }));
}

/** Every mark of these papers, by student and paper. */
async function marksOf(papers: ReadonlyArray<{ scheduleId: number; examId: number; maxMarks: number; passMarks: number }>): Promise<Map<number, ResultRow["marks"]>> {
  const out = new Map<number, ResultRow["marks"]>();
  if (papers.length === 0) return out;
  const paperById = new Map(papers.map((p) => [p.scheduleId, p]));
  const marks = await db.select().from(mark).where(inArray(mark.scheduleId, papers.map((p) => p.scheduleId)));
  const passPct = await passPercentOf(db, papers.map((p) => p.examId), marks.map((m) => m.enrollmentId));
  for (const m of marks) {
    const p = paperById.get(m.scheduleId)!;
    const pm = { marks: n(m.marksObtained), absent: m.isAbsent === 1, maxMarks: p.maxMarks, passMarks: passMarksFor(p, passPct(p.examId, m.enrollmentId)) };
    out.set(m.enrollmentId, { ...out.get(m.enrollmentId), [m.scheduleId]: { marks: pm.marks, absent: pm.absent, passMarks: pm.passMarks, outcome: paperOutcome(pm) } });
  }
  return out;
}

/**
 * Withhold one student's result (unpaid dues, discipline, an enquiry). The
 * computed outcome is kept; the student sees only that it is withheld, cannot
 * ask for re-evaluation or register for a supplementary paper, gets no
 * marksheet, and the marks do not count in the year result until released.
 */
export async function withholdResult(input: { resultId: number; reason: string; actorUserId: number }): Promise<{ examId: number; emails: ExamEmailNotice }> {
  const out = await withTransaction(async (tx) => {
    const r = (await tx.select().from(result).where(eq(result.resultId, input.resultId)).limit(1).for("update"))[0];
    if (!r) throw new ExamError("Result not found.");
    const e = (await tx.select().from(exam).where(eq(exam.examId, r.examId)).limit(1))[0];
    const why = withholdResultError({ examStatus: e.status, resultStatus: r.status, withheld: r.withheldAt != null, reason: input.reason });
    if (why) throw new ExamError(why);
    const reason = input.reason.trim();
    const now = utcNowSql();
    await tx
      .update(result)
      .set({ withheldReason: reason, withheldAt: now, withheldBy: input.actorUserId, updatedAt: now })
      .where(eq(result.resultId, r.resultId));
    await recordAudit(
      {
        userId: input.actorUserId,
        action: "exams.result.withhold",
        entityName: "result",
        entityId: r.resultId,
        oldValue: { withheld: false, status: r.status },
        newValue: { withheld: true, reason, examId: r.examId, enrollmentId: r.enrollmentId },
      },
      tx,
    );
    // Students see results only once published; publishing tells them it is withheld.
    const mail =
      e.status === "published"
        ? await queueExamEmails(tx, {
            templateCode: EXAM_EMAILS.resultWithheld,
            exam: e,
            students: [{ enrollmentId: r.enrollmentId, variables: { reason } }],
            relatedEntity: "result",
            relatedId: () => r.resultId,
          })
        : { outboxIds: [], notice: { skipped: null, emailed: 0, withoutEmail: [] } };
    return { examId: r.examId, mail };
  });
  await sendAfterCommit(out.mail.outboxIds);
  return { examId: out.examId, emails: out.mail.notice };
}

/** Release a withheld result: the student sees the computed result again. */
export async function releaseResult(input: { resultId: number; reason: string; actorUserId: number }): Promise<{ examId: number; emails: ExamEmailNotice }> {
  const config = await getExamConfig();
  const out = await withTransaction(async (tx) => {
    const r = (await tx.select().from(result).where(eq(result.resultId, input.resultId)).limit(1).for("update"))[0];
    if (!r) throw new ExamError("Result not found.");
    const e = (await tx.select().from(exam).where(eq(exam.examId, r.examId)).limit(1))[0];
    const why = releaseResultError({ examStatus: e.status, withheld: r.withheldAt != null, reason: input.reason });
    if (why) throw new ExamError(why);
    await tx
      .update(result)
      .set({ withheldReason: null, withheldAt: null, withheldBy: null, updatedAt: utcNowSql() })
      .where(eq(result.resultId, r.resultId));
    await recordAudit(
      {
        userId: input.actorUserId,
        action: "exams.result.release",
        entityName: "result",
        entityId: r.resultId,
        oldValue: { withheld: true, reason: r.withheldReason, withheldAt: r.withheldAt, withheldBy: r.withheldBy },
        newValue: { withheld: false, note: input.reason.trim(), status: r.status },
      },
      tx,
    );
    // Only a published exam's result reaches the student; a withdrawn one is emailed when republished.
    const mail =
      e.status === "published"
        ? await queueResultEmails(tx, e, {
            templateCode: EXAM_EMAILS.resultReleased,
            publishedOn: e.publishedOn,
            windowDays: config.reevaluationWindowDays,
            resultIds: [r.resultId],
          })
        : { outboxIds: [], notice: { skipped: null, emailed: 0, withoutEmail: [] } };
    return { examId: r.examId, mail };
  });
  await sendAfterCommit(out.mail.outboxIds);
  return { examId: out.examId, emails: out.mail.notice };
}

/** Whether this student's result in an exam is withheld. */
async function isResultWithheld(runner: Runner, examId: number, enrollmentId: number): Promise<boolean> {
  const r = await runner
    .select({ at: result.withheldAt })
    .from(result)
    .where(and(eq(result.examId, examId), eq(result.enrollmentId, enrollmentId)))
    .limit(1);
  return r[0]?.at != null;
}

// ---- Hall tickets ------------------------------------------------------------

export type HallTicketRow = RosterStudent & {
  ticketId: number | null;
  isEligible: boolean;
  blockReason: string | null;
  overrideReason: string | null;
  issuedOn: string | null;
  checkedAt: string | null;
};

export async function getHallTickets(examId: number): Promise<HallTicketRow[]> {
  const header = await getExamHeader(examId);
  if (!header) return [];
  const papers = await db.select({ id: examSchedule.scheduleId }).from(examSchedule).where(and(eq(examSchedule.examId, examId), eq(examSchedule.isActive, 1)));
  const roster = await examRoster(db, header, papers.map((p) => p.id));
  const tickets = await db.select().from(hallTicket).where(eq(hallTicket.examId, examId));
  const byEnr = new Map(tickets.map((t) => [t.enrollmentId, t]));
  return roster.map((r) => {
    const t = byEnr.get(r.enrollmentId);
    return {
      ...r,
      ticketId: t?.ticketId ?? null,
      isEligible: t ? t.isEligible === 1 : false,
      blockReason: t?.blockReason ?? null,
      overrideReason: t?.overrideReason ?? null,
      issuedOn: t?.issuedOn ?? null,
      checkedAt: t?.checkedAt ?? null,
    };
  });
}

/**
 * Why each student's hall ticket would be held back now (empty = may sit).
 * Read outside any write transaction: attendance, dues and clinical hours are other chunks' reads.
 */
async function hallTicketChecks(header: ExamHeader, config: ExamConfig, enrollmentIds: number[]): Promise<Map<number, string[]>> {
  const clinical = config.blockOnClinicalHours
    ? await getClinicalHoursShortages(enrollmentIds, clinicalHoursCutoff(header.startDate, todayKolkataIso()), config.clinicalHoursMinPercent)
    : new Map<number, ClinicalHoursShortage[]>();
  const bans = await bansInExam(header, enrollmentIds);
  const checks = new Map<number, string[]>();
  for (const enrollmentId of enrollmentIds) {
    const [att, dues] = await Promise.all([
      config.blockOnAttendance ? isEligible(enrollmentId) : Promise.resolve({ eligible: true, reasons: [] as string[] }),
      config.blockOnDues ? getDues(enrollmentId) : Promise.resolve({ overdue: 0 }),
    ]);
    checks.set(enrollmentId, [
      ...(bans.get(enrollmentId) ?? []),
      ...hallTicketBlockReasons({
        blockOnAttendance: config.blockOnAttendance,
        attendanceEligible: att.eligible,
        attendanceReasons: att.reasons,
        blockOnDues: config.blockOnDues,
        overdue: Number(dues.overdue) || 0,
        duesTolerance: config.duesTolerance,
        blockOnClinicalHours: config.blockOnClinicalHours,
        clinicalShortages: clinical.get(enrollmentId) ?? [],
        clinicalMinPercent: config.clinicalHoursMinPercent,
      }),
    ]);
  }
  return checks;
}

/** Students a discipline case keeps out of this exam, with the reason for their hall ticket. */
async function bansInExam(e: { startDate: string | null; endDate: string | null }, enrollmentIds: number[]): Promise<Map<number, string[]>> {
  const today = todayKolkataIso();
  const out = new Map<number, string[]>();
  for (const [id, bans] of await examBansOf(enrollmentIds)) {
    const here = bans.filter((b) => examInBan(e, b, today));
    if (here.length > 0) out.set(id, here.map((b) => banReason(b.caseNo)));
  }
  return out;
}

/**
 * After a discipline decision: holds back the tickets of the exams the student may
 * not sit, or checks them again once the ban is gone. An exam that has begun keeps
 * its tickets; its name comes back in `begun`, for the Exam Cell to deal with.
 */
export async function followExamBan(input: { studentId: number; actorUserId: number }): Promise<{ held: string[]; released: string[]; begun: string[] }> {
  const out = { held: [] as string[], released: [] as string[], begun: [] as string[] };
  const today = todayKolkataIso();
  const rows = await db
    .select({ ticketId: hallTicket.ticketId, isEligible: hallTicket.isEligible, blockReason: hallTicket.blockReason, enrollmentId: hallTicket.enrollmentId, examId: exam.examId, name: exam.name, status: exam.status, startDate: exam.startDate, endDate: exam.endDate })
    .from(hallTicket)
    .innerJoin(enrollment, eq(hallTicket.enrollmentId, enrollment.enrollmentId))
    .innerJoin(exam, eq(hallTicket.examId, exam.examId))
    .where(and(eq(enrollment.studentId, input.studentId), inArray(exam.status, ["scheduled", "ongoing"])));
  for (const t of rows) {
    const reasons = (await bansInExam(t, [t.enrollmentId])).get(t.enrollmentId) ?? [];
    if (reasons.length === 0) {
      if (t.isEligible === 0 && banHold(t.blockReason) && (await recheckHallTicket({ ticketId: t.ticketId, actorUserId: input.actorUserId, source: "discipline", feesOnly: false })).released) out.released.push(t.name);
      continue;
    }
    if (t.isEligible === 0) continue;
    if (examStarted(t, today)) {
      out.begun.push(t.name);
      continue;
    }
    const blockReason = reasons.join(BLOCK_REASON_SEPARATOR).slice(0, 255);
    const mail = await withTransaction(async (tx) => {
      const now = utcNowSql();
      await tx.update(hallTicket).set({ isEligible: 0, blockReason, issuedOn: null, overrideBy: null, overrideReason: null, checkedAt: now, updatedAt: now }).where(eq(hallTicket.ticketId, t.ticketId));
      await recordAudit({ userId: input.actorUserId, action: "exams.hallticket.hold", entityName: "hall_ticket", entityId: t.ticketId, oldValue: { isEligible: 1 }, newValue: { isEligible: 0, blockReason, source: "discipline" } }, tx);
      return queueTicketEmails(tx, t, [{ enrollmentId: t.enrollmentId, event: "held", blockReason }]);
    });
    await sendAfterCommit(mail.outboxIds);
    out.held.push(t.name);
  }
  return out;
}

/** Check every student on the roster and issue or hold their hall ticket. Overrides are kept. */
export async function generateHallTickets(input: {
  examId: number;
  actorUserId: number;
}): Promise<{ issued: number; blocked: number; overridden: number; emails: ExamEmailNotice }> {
  const header = await getExamHeader(input.examId);
  if (!header) throw new ExamError("Exam not found.");
  if (!header.hallTickets) throw new ExamError("This exam has no hall tickets.");
  if (header.status !== "scheduled" && header.status !== "ongoing") throw new ExamError(`The exam is ${header.status}.`);
  const config = await getExamConfig();
  const papers = await db.select({ id: examSchedule.scheduleId }).from(examSchedule).where(and(eq(examSchedule.examId, input.examId), eq(examSchedule.isActive, 1)));
  if (papers.length === 0) throw new ExamError("The exam has no papers.");
  const roster = await examRoster(db, header, papers.map((p) => p.id));
  if (roster.length === 0) throw new ExamError("No students sit this exam.");
  const checks = await hallTicketChecks(header, config, roster.map((r) => r.enrollmentId));

  const today = todayKolkataIso();
  const out = await withTransaction(async (tx) => {
    const tally = { issued: 0, blocked: 0, overridden: 0 };
    const changes: { enrollmentId: number; event: "issued" | "held"; blockReason: string | null }[] = [];
    const existing = await tx.select().from(hallTicket).where(eq(hallTicket.examId, input.examId)).for("update");
    const byEnr = new Map(existing.map((t) => [t.enrollmentId, t]));
    const now = utcNowSql();
    for (const r of roster) {
      const reasons = checks.get(r.enrollmentId) ?? [];
      const blockReason = reasons.length ? reasons.join(BLOCK_REASON_SEPARATOR).slice(0, 255) : null;
      const cur = byEnr.get(r.enrollmentId);
      // Overrides stay; once the exam has begun an issued ticket is never taken back (a new shortfall is only noted).
      const started = examStarted(header, today);
      if (cur && (started || !reasons.some(isBanReason)) && keepsIssuedTicket({ started, current: cur })) {
        if (cur.overrideBy) tally.overridden += 1;
        else tally.issued += 1;
        await tx.update(hallTicket).set({ blockReason, checkedAt: now, updatedAt: now }).where(eq(hallTicket.ticketId, cur.ticketId));
        continue;
      }
      const eligible = reasons.length === 0;
      if (eligible) tally.issued += 1;
      else tally.blocked += 1;
      const event = hallTicketEmailEvent(hallTicketState(cur), eligible ? "issued" : "held");
      if (event) changes.push({ enrollmentId: r.enrollmentId, event, blockReason });
      const values = {
        isEligible: eligible ? 1 : 0,
        blockReason,
        issuedOn: eligible ? (cur?.issuedOn ?? today) : null,
        checkedAt: now,
        ...(eligible ? {} : { overrideBy: null, overrideReason: null }),
      };
      if (cur) await tx.update(hallTicket).set({ ...values, updatedAt: now }).where(eq(hallTicket.ticketId, cur.ticketId));
      else await tx.insert(hallTicket).values({ examId: input.examId, enrollmentId: r.enrollmentId, ...values });
    }
    await recordAudit(
      { userId: input.actorUserId, action: "exams.hallticket.generate", entityName: "exam", entityId: input.examId, newValue: tally },
      tx,
    );
    const mail = await queueTicketEmails(tx, header, changes);
    return { tally, mail };
  });
  await sendAfterCommit(out.mail.outboxIds);
  return { ...out.tally, emails: out.mail.notice };
}

export async function overrideHallTicket(input: {
  ticketId: number;
  reason: string;
  actorUserId: number;
}): Promise<{ examId: number; emails: ExamEmailNotice }> {
  if (input.reason.trim().length < 5) throw new ExamError("Give a reason (at least 5 characters) for issuing a blocked hall ticket.");
  const out = await withTransaction(async (tx) => {
    const cur = await tx.select().from(hallTicket).where(eq(hallTicket.ticketId, input.ticketId)).limit(1).for("update");
    const t = cur[0];
    if (!t) throw new ExamError("Hall ticket not found.");
    if (t.isEligible === 1) throw new ExamError("This hall ticket is not blocked.");
    const e = (await tx.select().from(exam).where(eq(exam.examId, t.examId)).limit(1))[0];
    if (e.status !== "scheduled" && e.status !== "ongoing") throw new ExamError(`The exam is ${e.status}.`);
    if ((await bansInExam(e, [t.enrollmentId])).has(t.enrollmentId)) throw new ExamError("The Principal does not allow this student to sit exams. Only cancelling the discipline case changes that.");
    await tx
      .update(hallTicket)
      .set({
        isEligible: 1,
        overrideReason: input.reason.trim().slice(0, 255),
        overrideBy: input.actorUserId,
        issuedOn: todayKolkataIso(),
        updatedAt: utcNowSql(),
      })
      .where(eq(hallTicket.ticketId, t.ticketId));
    await recordAudit(
      {
        userId: input.actorUserId,
        action: "exams.hallticket.override",
        entityName: "hall_ticket",
        entityId: t.ticketId,
        oldValue: { isEligible: 0, blockReason: t.blockReason },
        newValue: { isEligible: 1, reason: input.reason.trim() },
      },
      tx,
    );
    const mail = await queueTicketEmails(tx, e, [{ enrollmentId: t.enrollmentId, event: "issued", blockReason: null }]);
    return { examId: t.examId, mail };
  });
  await sendAfterCommit(out.mail.outboxIds);
  return { examId: out.examId, emails: out.mail.notice };
}

export type TicketRecheck = {
  ticketId: number;
  examId: number;
  examName: string;
  enrollmentId: number;
  released: boolean;
  /** Reasons still holding the ticket back (empty when released). */
  reasons: string[];
  /** Whether the student was emailed that the ticket is issued. */
  emailed: boolean;
};

/**
 * Re-check one held-back hall ticket and issue it when nothing holds it back
 * any more. Used by the fees office after dues are cleared, and automatically
 * after a payment or discount. It never holds back or takes
 * away a ticket: an issued ticket is left as it is. `feesOnly` refuses tickets
 * that are not held back for fees (the fees office's limit).
 */
export async function recheckHallTicket(input: {
  ticketId: number;
  actorUserId: number | null;
  source: "fees_office" | "payment" | "discipline";
  feesOnly: boolean;
}): Promise<TicketRecheck> {
  const t0 = (await db.select().from(hallTicket).where(eq(hallTicket.ticketId, input.ticketId)).limit(1))[0];
  if (!t0) throw new ExamError("Hall ticket not found.");
  const header = await getExamHeader(t0.examId);
  if (!header || !header.hallTickets) throw new ExamError("Hall ticket not found.");
  if (header.status !== "scheduled" && header.status !== "ongoing") throw new ExamError(`The exam is ${header.status}.`);
  if (hallTicketState(t0) === "issued") throw new ExamError("This hall ticket is already issued.");
  if (input.feesOnly && !duesHold(t0.blockReason)) {
    throw new ExamError("This hall ticket is not held back for fees. Only the exam office can deal with it.");
  }
  const reasons = (await hallTicketChecks(header, await getExamConfig(), [t0.enrollmentId])).get(t0.enrollmentId) ?? [];
  const out = await withTransaction(async (tx) => {
    const t = (await tx.select().from(hallTicket).where(eq(hallTicket.ticketId, t0.ticketId)).limit(1).for("update"))[0];
    const base = { ticketId: t.ticketId, examId: header.examId, examName: header.name, enrollmentId: t.enrollmentId };
    // Issued meanwhile (override or another re-check): nothing to do.
    if (hallTicketState(t) === "issued") return { res: { ...base, released: false, reasons: [], emailed: false }, outboxIds: [] as number[] };
    const now = utcNowSql();
    const released = reasons.length === 0;
    const blockReason = released ? null : reasons.join(BLOCK_REASON_SEPARATOR).slice(0, 255);
    await tx
      .update(hallTicket)
      .set(released ? { isEligible: 1, blockReason, issuedOn: todayKolkataIso(), checkedAt: now, updatedAt: now } : { blockReason, checkedAt: now, updatedAt: now })
      .where(eq(hallTicket.ticketId, t.ticketId));
    await recordAudit(
      {
        userId: input.actorUserId,
        action: released ? "exams.hallticket.release" : "exams.hallticket.recheck",
        entityName: "hall_ticket",
        entityId: t.ticketId,
        oldValue: { isEligible: 0, blockReason: t.blockReason },
        newValue: { isEligible: released ? 1 : 0, blockReason, source: input.source },
      },
      tx,
    );
    const mail = released
      ? await queueTicketEmails(tx, header, [{ enrollmentId: t.enrollmentId, event: "issued", blockReason: null }])
      : { outboxIds: [] as number[] };
    return { res: { ...base, released, reasons, emailed: mail.outboxIds.length > 0 }, outboxIds: mail.outboxIds };
  });
  await sendAfterCommit(out.outboxIds);
  return out.res;
}

/**
 * After a payment or discount: re-check every held-back hall
 * ticket of the student (any of their enrollments) in exams that are still
 * scheduled or ongoing, and issue those that nothing holds back any more.
 * Never throws: the payment has already been saved, so a failure here is only
 * logged and the fees office can re-check by hand.
 */
export async function recheckHallTicketsAfterPayment(input: { enrollmentId?: number | null; paymentId?: number | null; actorUserId: number | null }): Promise<TicketRecheck[]> {
  try {
    let enrollmentId = input.enrollmentId ?? null;
    if (!enrollmentId && input.paymentId) {
      const r = await db
        .select({ enrollmentId: invoice.enrollmentId })
        .from(payment)
        .innerJoin(invoice, eq(payment.invoiceId, invoice.invoiceId))
        .where(eq(payment.paymentId, input.paymentId))
        .limit(1);
      enrollmentId = r[0]?.enrollmentId ?? null;
    }
    if (!enrollmentId) return [];
    const st = await db.select({ studentId: enrollment.studentId }).from(enrollment).where(eq(enrollment.enrollmentId, enrollmentId)).limit(1);
    if (!st[0]) return [];
    const held = await db
      .select({ ticketId: hallTicket.ticketId, blockReason: hallTicket.blockReason })
      .from(hallTicket)
      .innerJoin(enrollment, eq(hallTicket.enrollmentId, enrollment.enrollmentId))
      .innerJoin(exam, eq(hallTicket.examId, exam.examId))
      .where(
        and(
          eq(enrollment.studentId, st[0].studentId),
          eq(hallTicket.isEligible, 0),
          inArray(exam.status, ["scheduled", "ongoing"]),
        ),
      );
    const out: TicketRecheck[] = [];
    for (const t of held.filter((h) => duesHold(h.blockReason))) {
      try {
        out.push(await recheckHallTicket({ ticketId: t.ticketId, actorUserId: input.actorUserId, source: "payment", feesOnly: true }));
      } catch (e) {
        console.warn("[exams] hall ticket re-check after payment failed", t.ticketId, (e as Error).message);
      }
    }
    return out;
  } catch (e) {
    console.warn("[exams] hall ticket re-check after payment failed", (e as Error).message);
    return [];
  }
}

export type FeeHoldRow = {
  ticketId: number;
  examId: number;
  examName: string;
  examStatus: string;
  examStart: string | null;
  enrollmentId: number;
  studentId: number;
  name: string;
  admissionNo: string;
  rollNo: string | null;
  batchName: string;
  /** Reasons other than fees, which only the exam cell can deal with. */
  otherReasons: string[];
  storedReason: string | null;
  checkedAt: string | null;
  /** Live from the fees ledger. */
  overdue: number;
  totalDue: number;
};

/** Hall tickets held back for fees in exams that are still scheduled or ongoing (for the fees office). */
export async function listFeeHolds(): Promise<FeeHoldRow[]> {
  const rows = await db
    .select({
      ticketId: hallTicket.ticketId,
      examId: exam.examId,
      examName: exam.name,
      examStatus: exam.status,
      examStart: exam.startDate,
      enrollmentId: enrollment.enrollmentId,
      studentId: student.studentId,
      name: student.name,
      admissionNo: student.admissionNo,
      rollNo: enrollment.rollNo,
      batchName: batch.name,
      blockReason: hallTicket.blockReason,
      checkedAt: hallTicket.checkedAt,
    })
    .from(hallTicket)
    .innerJoin(exam, eq(hallTicket.examId, exam.examId))
    .innerJoin(enrollment, eq(hallTicket.enrollmentId, enrollment.enrollmentId))
    .innerJoin(student, eq(enrollment.studentId, student.studentId))
    .innerJoin(batch, eq(enrollment.batchId, batch.batchId))
    .where(and(eq(hallTicket.isEligible, 0), inArray(exam.status, ["scheduled", "ongoing"])))
    .orderBy(asc(exam.startDate), asc(exam.examId), asc(enrollment.rollNo));
  const out: FeeHoldRow[] = [];
  for (const r of rows) {
    const hold = duesHold(r.blockReason);
    if (!hold) continue;
    const dues = await getDues(r.enrollmentId);
    out.push({
      ticketId: r.ticketId,
      examId: r.examId,
      examName: r.examName,
      examStatus: r.examStatus,
      examStart: r.examStart,
      enrollmentId: r.enrollmentId,
      studentId: r.studentId,
      name: r.name,
      admissionNo: r.admissionNo,
      rollNo: r.rollNo,
      batchName: r.batchName,
      otherReasons: hold.other,
      storedReason: r.blockReason,
      checkedAt: r.checkedAt,
      overdue: Number(dues.overdue) || 0,
      totalDue: Number(dues.totalDue) || 0,
    });
  }
  return out;
}

export type HallTicketView = {
  header: ExamHeader;
  student: RosterStudent & { photoUrl: string | null; registrationNo: string | null };
  examRoll: string | null;
  ticket: { ticketId: number; issuedOn: string | null };
  papers: ExamPaper[];
};

/** An issued hall ticket, ready to print. Null when it is not issued (blocked or not generated). */
export async function getHallTicketView(examId: number, enrollmentId: number): Promise<HallTicketView | null> {
  return (await getHallTicketViews(examId, enrollmentId))[0] ?? null;
}

/** The issued hall tickets of an exam in roll order, or of one student. */
export async function getHallTicketViews(examId: number, enrollmentId: number | null = null): Promise<HallTicketView[]> {
  const header = await getExamHeader(examId);
  if (!header || !header.hallTickets) return [];
  const rows = await db
    .select({ ...rosterCols, photoUrl: student.photoUrl, registrationNo: student.councilEnrollmentNo, ticketId: hallTicket.ticketId, issuedOn: hallTicket.issuedOn })
    .from(hallTicket)
    .innerJoin(enrollment, eq(hallTicket.enrollmentId, enrollment.enrollmentId))
    .innerJoin(student, eq(enrollment.studentId, student.studentId))
    .where(and(eq(hallTicket.examId, examId), eq(hallTicket.isEligible, 1), enrollmentId === null ? undefined : eq(hallTicket.enrollmentId, enrollmentId)));
  if (rows.length === 0) return [];
  const [all, rolls] = await Promise.all([getExamPapers(examId), examRolls(examId)]);
  const papers = all.sort(inOrder);
  // Of a supplementary exam a student writes only the papers they registered for.
  const regs =
    header.kind === "supplementary" && papers.length > 0
      ? await db
          .select({ scheduleId: supplementaryRegistration.scheduleId, enrollmentId: supplementaryRegistration.enrollmentId })
          .from(supplementaryRegistration)
          .where(and(inArray(supplementaryRegistration.scheduleId, papers.map((p) => p.scheduleId)), eq(supplementaryRegistration.status, "registered")))
      : null;
  return rows.sort(byRoll).map(({ ticketId, issuedOn, ...who }) => ({
    header,
    student: who,
    examRoll: rolls.get(who.enrollmentId) ?? null,
    ticket: { ticketId, issuedOn },
    papers: regs ? papers.filter((p) => regs.some((r) => r.scheduleId === p.scheduleId && r.enrollmentId === who.enrollmentId)) : papers,
  }));
}

// ---- Billing helpers ---------------------------------------------------------

/** Exam charges go on the student's current (active) enrollment invoice when there is one. */
async function billingEnrollment(tx: Tx, enrollmentId: number): Promise<number> {
  const e = await tx.select({ studentId: enrollment.studentId }).from(enrollment).where(eq(enrollment.enrollmentId, enrollmentId)).limit(1);
  if (!e[0]) return enrollmentId;
  const active = await tx
    .select({ enrollmentId: enrollment.enrollmentId })
    .from(enrollment)
    .where(and(eq(enrollment.studentId, e[0].studentId), eq(enrollment.status, "active")))
    .orderBy(desc(enrollment.enrollmentId))
    .limit(1);
  return active[0]?.enrollmentId ?? enrollmentId;
}

async function chargeExamFee(
  tx: Tx,
  params: { enrollmentId: number; amount: number; description: string; referenceId: number; feeHeadName: string; actorUserId: number },
): Promise<number> {
  const head = await tx
    .select({ headId: feeHead.headId })
    .from(feeHead)
    .where(and(eq(feeHead.name, params.feeHeadName), eq(feeHead.isActive, 1)))
    .limit(1);
  const billTo = await billingEnrollment(tx, params.enrollmentId);
  try {
    const line = await tx.transaction((sp) =>
      createInvoiceLine(
        {
          enrollmentId: billTo,
          headId: head[0]?.headId ?? null,
          description: params.description.slice(0, 250),
          amount: params.amount,
          source: "extra_charge",
          referenceId: params.referenceId,
          actorUserId: params.actorUserId,
        },
        sp,
      ),
    );
    return line.invoiceId;
  } catch (e) {
    console.warn("[exams] could not add the exam fee to the invoice", params.referenceId, (e as Error).message);
    throw new ExamError("The fee could not be added to the fee invoice, so nothing was saved. Ask the accounts office to check the student's fee record.");
  }
}

// ---- Re-evaluation -----------------------------------------------------------

export async function requestReevaluation(input: {
  markId: number;
  typeId: number;
  reason: string | null;
  allowedEnrollmentIds: number[] | null;
  actorUserId: number;
}): Promise<{ requestId: number; fee: number }> {
  const [config, types] = await Promise.all([getExamConfig(), getReevaluationTypes()]);
  const type = types.find((t) => t.valueId === input.typeId);
  if (!type) throw new ExamError("Choose re-totalling or re-evaluation.");
  const today = todayKolkataIso();
  return withTransaction(async (tx) => {
    const ms = await tx.select().from(mark).where(eq(mark.markId, input.markId)).limit(1).for("update");
    const m = ms[0];
    if (!m) throw new ExamError("Mark not found.");
    if (input.allowedEnrollmentIds && !input.allowedEnrollmentIds.includes(m.enrollmentId)) throw new ExamError("Mark not found.");
    const p = (await tx.select().from(examSchedule).where(eq(examSchedule.scheduleId, m.scheduleId)).limit(1))[0];
    const e = (await tx.select().from(exam).where(eq(exam.examId, p.examId)).limit(1))[0];
    if (!kindAllowsReevaluation(e.kind)) throw new ExamError("Re-evaluation is only available for final and supplementary exams.");
    if (e.status !== "published") throw new ExamError("Results for this exam are not published.");
    const win = reevaluationWindow({ publishedOn: e.publishedOn, windowDays: config.reevaluationWindowDays, today });
    if (!win.open) throw new ExamError("The re-evaluation window for this exam has closed.");
    if (m.isAbsent === 1 || m.marksObtained == null) throw new ExamError("There is no answer script to review for an absent paper.");
    if (await isResultWithheld(tx, e.examId, m.enrollmentId)) throw new ExamError("This result is withheld. Ask the exam office.");
    const open = await tx
      .select({ id: reevaluationRequest.requestId })
      .from(reevaluationRequest)
      .where(and(eq(reevaluationRequest.markId, m.markId), eq(reevaluationRequest.status, "pending")))
      .limit(1);
    if (open[0]) throw new ExamError("A request for this paper is already pending.");

    const ins = await tx.insert(reevaluationRequest).values({
      markId: m.markId,
      enrollmentId: m.enrollmentId,
      requestType: type.code,
      typeId: type.valueId,
      fee: type.fee.toFixed(2),
      reason: input.reason?.trim().slice(0, 255) || null,
      oldMarks: m.marksObtained,
      status: "pending",
      requestedOn: today,
      requestedBy: input.actorUserId,
    });
    const requestId = Number(ins[0].insertId);
    if (type.fee > 0) {
      const c = (
        await tx
          .select({ code: course.code })
          .from(courseOffering)
          .innerJoin(curriculumCourse, eq(courseOffering.ccId, curriculumCourse.ccId))
          .innerJoin(course, eq(curriculumCourse.courseId, course.courseId))
          .where(eq(courseOffering.offeringId, p.offeringId))
          .limit(1)
      )[0];
      const invoiceId = await chargeExamFee(tx, {
        enrollmentId: m.enrollmentId,
        amount: type.fee,
        description: `${type.label} — ${c?.code ?? "paper"} (${e.name})`,
        referenceId: requestId,
        feeHeadName: config.feeHeadName,
        actorUserId: input.actorUserId,
      });
      await tx.update(reevaluationRequest).set({ invoiceId }).where(eq(reevaluationRequest.requestId, requestId));
    }
    await recordAudit(
      {
        userId: input.actorUserId,
        action: "exams.reevaluation.request",
        entityName: "reevaluation_request",
        entityId: requestId,
        newValue: { markId: m.markId, type: type.code, fee: type.fee, oldMarks: n(m.marksObtained) },
      },
      tx,
    );
    return { requestId, fee: type.fee };
  });
}

export async function decideReevaluation(input: {
  requestId: number;
  decision: "review" | "reject";
  newMarks: number | null;
  remarks: string | null;
  actorUserId: number;
}): Promise<{ status: string }> {
  const remarks = input.remarks?.trim().slice(0, 255) || null;
  if (input.decision === "reject" && (!remarks || remarks.length < 5)) throw new ExamError("Give a reason (at least 5 characters) for rejecting the request.");
  const { items: bands } = await getGradeScale();
  const st = await db.select({ staffId: staff.staffId }).from(staff).where(eq(staff.userId, input.actorUserId)).limit(1);
  const today = todayKolkataIso();
  return withTransaction(async (tx) => {
    const rs = await tx.select().from(reevaluationRequest).where(eq(reevaluationRequest.requestId, input.requestId)).limit(1).for("update");
    const r = rs[0];
    if (!r) throw new ExamError("Request not found.");
    if (r.status !== "pending") throw new ExamError("This request has already been decided.");
    const decided = { decidedOn: today, decidedByUser: input.actorUserId, reviewedBy: st[0]?.staffId ?? null, decisionRemarks: remarks, updatedAt: utcNowSql() };
    if (input.decision === "reject") {
      await tx.update(reevaluationRequest).set({ status: "rejected", ...decided }).where(eq(reevaluationRequest.requestId, r.requestId));
      await recordAudit(
        { userId: input.actorUserId, action: "exams.reevaluation.reject", entityName: "reevaluation_request", entityId: r.requestId, newValue: { remarks } },
        tx,
      );
      return { status: "rejected" };
    }
    const m = (await tx.select().from(mark).where(eq(mark.markId, r.markId)).limit(1).for("update"))[0];
    const p = (await tx.select().from(examSchedule).where(eq(examSchedule.scheduleId, m.scheduleId)).limit(1))[0];
    const e = (await tx.select().from(exam).where(eq(exam.examId, p.examId)).limit(1).for("update"))[0];
    if (e.status !== "published") throw new ExamError("The exam's results are not published; correct the marks on the paper instead.");
    const oldMarks = n(m.marksObtained);
    const verdict = reevaluationDecision({ oldMarks, newMarks: input.newMarks ?? Number.NaN, maxMarks: p.maxMarks });
    if ("error" in verdict) throw new ExamError(verdict.error);
    await tx
      .update(reevaluationRequest)
      .set({ status: verdict.status, newMarks: markStr(input.newMarks), ...decided })
      .where(eq(reevaluationRequest.requestId, r.requestId));
    if (verdict.status === "changed") {
      await tx
        .update(mark)
        .set({ marksObtained: markStr(input.newMarks), remarks: `Revised on re-evaluation (request #${r.requestId})`, updatedAt: utcNowSql() })
        .where(eq(mark.markId, m.markId));
      await storeResults(tx, e, [m.enrollmentId], bands, e.publishedOn ?? today);
      const res = await tx
        .select({ resultId: result.resultId })
        .from(result)
        .where(and(eq(result.examId, e.examId), eq(result.enrollmentId, m.enrollmentId)))
        .limit(1);
      if (res[0]) await tx.update(marksheet).set({ revisedOn: today }).where(eq(marksheet.resultId, res[0].resultId));
    }
    await recordAudit(
      {
        userId: input.actorUserId,
        action: "exams.reevaluation.decide",
        entityName: "reevaluation_request",
        entityId: r.requestId,
        oldValue: { marks: oldMarks },
        newValue: { marks: input.newMarks, status: verdict.status, remarks },
      },
      tx,
    );
    return { status: verdict.status };
  });
}

export type ReevaluationRow = {
  requestId: number;
  status: string;
  typeLabel: string;
  fee: number;
  reason: string | null;
  oldMarks: number | null;
  newMarks: number | null;
  requestedOn: string | null;
  decidedOn: string | null;
  decisionRemarks: string | null;
  reviewMarks: number | null;
  reviewRemarks: string | null;
  reviewerName: string | null;
  reviewedAt: string | null;
  offeringId: number;
  invoiceId: number | null;
  markId: number;
  scheduleId: number;
  maxMarks: number;
  examId: number;
  examName: string;
  courseCode: string;
  courseTitle: string;
  componentLabel: string;
  enrollmentId: number;
  studentName: string;
  admissionNo: string;
  rollNo: string | null;
};

async function loadReevaluations(where: ReturnType<typeof and>): Promise<ReevaluationRow[]> {
  const typeLabels = new Map((await getReevaluationTypes()).map((t) => [t.valueId, t.label]));
  const rows = await orNone(
    db
    .select({
      requestId: reevaluationRequest.requestId,
      status: reevaluationRequest.status,
      typeId: reevaluationRequest.typeId,
      requestType: reevaluationRequest.requestType,
      fee: reevaluationRequest.fee,
      reason: reevaluationRequest.reason,
      oldMarks: reevaluationRequest.oldMarks,
      newMarks: reevaluationRequest.newMarks,
      requestedOn: reevaluationRequest.requestedOn,
      decidedOn: reevaluationRequest.decidedOn,
      decisionRemarks: reevaluationRequest.decisionRemarks,
      reviewMarks: reevaluationRequest.reviewMarks,
      reviewRemarks: reevaluationRequest.reviewRemarks,
      reviewerName: staff.name,
      reviewedAt: reevaluationRequest.reviewedAt,
      offeringId: examSchedule.offeringId,
      invoiceId: reevaluationRequest.invoiceId,
      markId: mark.markId,
      scheduleId: examSchedule.scheduleId,
      maxMarks: examSchedule.maxMarks,
      examId: exam.examId,
      examName: exam.name,
      courseCode: course.code,
      courseTitle: course.title,
      componentLabel: examType.name,
      enrollmentId: enrollment.enrollmentId,
      studentName: student.name,
      admissionNo: student.admissionNo,
      rollNo: enrollment.rollNo,
    })
    .from(reevaluationRequest)
    .innerJoin(mark, eq(reevaluationRequest.markId, mark.markId))
    .innerJoin(examSchedule, eq(mark.scheduleId, examSchedule.scheduleId))
    .innerJoin(exam, eq(examSchedule.examId, exam.examId))
    .innerJoin(courseOffering, eq(examSchedule.offeringId, courseOffering.offeringId))
    .innerJoin(curriculumCourse, eq(courseOffering.ccId, curriculumCourse.ccId))
    .innerJoin(course, eq(curriculumCourse.courseId, course.courseId))
    .leftJoin(assessmentComponent, eq(examSchedule.componentId, assessmentComponent.componentId))
    .leftJoin(examType, eq(examType.examTypeId, paperTypeId))
    .innerJoin(enrollment, eq(reevaluationRequest.enrollmentId, enrollment.enrollmentId))
    .innerJoin(student, eq(enrollment.studentId, student.studentId))
    .leftJoin(staff, eq(reevaluationRequest.reviewStaffId, staff.staffId))
    .where(where)
    .orderBy(desc(reevaluationRequest.requestId))
    .limit(500),
  );
  return rows.map(({ typeId, requestType, ...r }) => ({
    ...r,
    typeLabel: (typeId != null ? typeLabels.get(typeId) : null) ?? requestType,
    fee: Number(r.fee ?? 0),
    oldMarks: n(r.oldMarks),
    newMarks: n(r.newMarks),
    reviewMarks: n(r.reviewMarks),
    componentLabel: r.componentLabel ?? "Paper",
  }));
}

/**
 * Re-evaluation requests by status. `offeringIds` limits the list to papers of
 * those course offerings (a teacher's own papers); an empty list returns nothing.
 */
export async function listReevaluations(status: string | null, opts: { offeringIds?: number[]; requestId?: number } = {}): Promise<ReevaluationRow[]> {
  if (opts.offeringIds && opts.offeringIds.length === 0) return [];
  return loadReevaluations(
    and(
      status ? eq(reevaluationRequest.status, status) : undefined,
      opts.requestId ? eq(reevaluationRequest.requestId, opts.requestId) : undefined,
      opts.offeringIds ? inArray(examSchedule.offeringId, opts.offeringIds) : undefined,
    ),
  );
}

/** Pending requests on these offerings' papers that the teacher has not reviewed yet. */
export async function countAwaitingTeacherReview(offeringIds: number[]): Promise<number> {
  if (offeringIds.length === 0) return 0;
  const r = await db
    .select({ c: sql<number>`COUNT(*)` })
    .from(reevaluationRequest)
    .innerJoin(mark, eq(reevaluationRequest.markId, mark.markId))
    .innerJoin(examSchedule, eq(mark.scheduleId, examSchedule.scheduleId))
    .where(
      and(
        eq(reevaluationRequest.status, "pending"),
        isNull(reevaluationRequest.reviewedAt),
        inArray(examSchedule.offeringId, offeringIds),
      ),
    );
  return Number(r[0]?.c ?? 0);
}

/**
 * The teacher of the paper re-checks the script and records proposed marks and
 * a note. The request stays pending; the exam cell decides. Can be revised
 * until then.
 */
export async function submitReevaluationReview(input: {
  requestId: number;
  reviewMarks: number;
  remarks: string | null;
  actorUserId: number;
}): Promise<{ changed: boolean }> {
  const st = await db.select({ staffId: staff.staffId }).from(staff).where(eq(staff.userId, input.actorUserId)).limit(1);
  const staffId = st[0]?.staffId ?? null;
  return withTransaction(async (tx) => {
    const rs = await tx.select().from(reevaluationRequest).where(eq(reevaluationRequest.requestId, input.requestId)).limit(1).for("update");
    const r = rs[0];
    if (!r) throw new ExamError("Request not found.");
    const m = (await tx.select().from(mark).where(eq(mark.markId, r.markId)).limit(1))[0];
    const p = m ? (await tx.select().from(examSchedule).where(eq(examSchedule.scheduleId, m.scheduleId)).limit(1))[0] : undefined;
    if (!m || !p) throw new ExamError("Paper not found.");
    // Also when the exam office enters the marks: who teaches the subject can check the answer sheet.
    const teachesPaper = staffId != null && (await listTaughtOfferingIds(staffId)).includes(p.offeringId);
    const remarks = input.remarks?.trim() || null;
    const check = checkTeacherReview({
      requestStatus: r.status,
      teachesPaper,
      oldMarks: n(m.marksObtained),
      reviewMarks: input.reviewMarks,
      maxMarks: p.maxMarks,
      remarks,
    });
    if ("error" in check) throw new ExamError(check.error);
    const next = { reviewMarks: markStr(input.reviewMarks), reviewRemarks: remarks, reviewStaffId: staffId, reviewedAt: utcNowSql() };
    await tx
      .update(reevaluationRequest)
      .set({ ...next, updatedAt: utcNowSql() })
      .where(eq(reevaluationRequest.requestId, r.requestId));
    await recordAudit(
      {
        userId: input.actorUserId,
        action: "exams.reevaluation.review",
        entityName: "reevaluation_request",
        entityId: r.requestId,
        oldValue: r.reviewedAt ? { reviewMarks: n(r.reviewMarks), reviewRemarks: r.reviewRemarks, reviewStaffId: r.reviewStaffId } : { marks: n(m.marksObtained) },
        newValue: { reviewMarks: input.reviewMarks, reviewRemarks: remarks, reviewStaffId: staffId },
      },
      tx,
    );
    return { changed: check.changed };
  });
}

export async function countPendingReevaluations(): Promise<number> {
  const r = await db.select({ c: sql<number>`COUNT(*)` }).from(reevaluationRequest).where(eq(reevaluationRequest.status, "pending"));
  return Number(r[0]?.c ?? 0);
}

// ---- Supplementary exams -----------------------------------------------------

export async function createSupplementaryExam(input: {
  parentExamId: number;
  name: string;
  actorUserId: number;
}): Promise<{ examId: number; papers: number }> {
  return withTransaction(async (tx) => {
    const ps = await tx.select().from(exam).where(eq(exam.examId, input.parentExamId)).limit(1).for("update");
    const parent = ps[0];
    if (!parent) throw new ExamError("Exam not found.");
    if (parent.kind !== "final") throw new ExamError("Supplementary exams are created from a final exam.");
    if (parent.status !== "published") throw new ExamError("Publish the final exam's results first.");
    const open = await tx
      .select({ examId: exam.examId })
      .from(exam)
      .where(and(eq(exam.parentExamId, parent.examId), inArray(exam.status, ["draft", "scheduled", "ongoing"])))
      .limit(1);
    if (open[0]) throw new ExamError("There is a supplementary exam for this exam already.");
    const all = await tx.select().from(examSchedule).where(and(eq(examSchedule.examId, parent.examId), eq(examSchedule.isActive, 1)));
    // Only what somebody still has to write again, so no date is asked for a paper nobody sits.
    const outcomes = await latestPaperOutcomes(tx, parent.examId, null);
    const again = new Set([...outcomes].filter(([, o]) => needsSupplementary(o)).map(([key]) => key.slice(key.indexOf(":"))));
    const papers = all.filter((p) => again.has(paperKey(0, p).slice(1)));
    if (papers.length === 0) throw new ExamError("Nobody has a paper to write again.");
    const name = (input.name.trim() || `${parent.name}, supplementary`).slice(0, 255);
    const ins = await tx.insert(exam).values({
      ayId: parent.ayId,
      batchId: parent.batchId,
      yearNo: parent.yearNo,
      examTypeId: parent.examTypeId,
      kind: "supplementary",
      parentExamId: parent.examId,
      name,
      status: "draft",
      createdBy: input.actorUserId,
    });
    const examId = Number(ins[0].insertId);
    const [own] = await tx.select().from(examOption).where(eq(examOption.examId, parent.examId)).limit(1);
    if (own) await tx.insert(examOption).values({ ...own, examId, noClasses: 0 });
    const totals = await internalPartsOfPapers(tx, papers.map((p) => p.scheduleId));
    for (const p of papers) {
      const [paper] = await tx.insert(examSchedule).values({
        examId,
        offeringId: p.offeringId,
        componentId: p.componentId,
        examTypeId: p.examTypeId,
        maxMarks: p.maxMarks,
        passMarks: p.passMarks,
        durationMin: p.durationMin,
        createdBy: input.actorUserId,
      });
      const internal = totals.get(p.scheduleId);
      if (internal) await tx.insert(examPaperInternal).values({ scheduleId: Number(paper.insertId), componentId: internal.componentId });
    }
    await recordAudit(
      { userId: input.actorUserId, action: "exams.supplementary.create", entityName: "exam", entityId: examId, newValue: { parentExamId: parent.examId, name, papers: papers.length } },
      tx,
    );
    return { examId, papers: papers.length };
  });
}

/** The same paper in an exam and its supplementary exams. */
const paperKey = (enrollmentId: number, p: { offeringId: number; componentId: number | null; examTypeId: number | null }) =>
  `${enrollmentId}:${p.offeringId}:${p.componentId ?? `t${p.examTypeId}`}`;

type LatestPaperMark = PaperMark & {
  examId: number;
  /** The student was kept out of that sitting (hall ticket not issued); counts as missed. */
  notPermitted: boolean;
  /** The student's result in that sitting is withheld. */
  withheld: boolean;
};

/**
 * The latest published outcome of each (offering, component) paper for the
 * given enrollments, across a final exam and its supplementary exams. A
 * student kept out of a sitting (result `not_permitted`) has no marks there;
 * each paper they were due to sit counts as missed, so they may re-sit it.
 */
async function latestPaperOutcomes(runner: Runner, rootExamId: number, enrollmentIds: number[] | null): Promise<Map<string, LatestPaperMark>> {
  const family = and(or(eq(exam.examId, rootExamId), eq(exam.parentExamId, rootExamId)), eq(exam.status, "published"));
  const forEnrollments = (col: typeof mark.enrollmentId | typeof result.enrollmentId) =>
    enrollmentIds ? inArray(col, enrollmentIds.length ? enrollmentIds : [0]) : undefined;
  const [rows, kept] = await Promise.all([
    runner
      .select({
        enrollmentId: mark.enrollmentId,
        offeringId: examSchedule.offeringId,
        componentId: examSchedule.componentId,
        examTypeId: examSchedule.examTypeId,
        examId: exam.examId,
        publishedOn: exam.publishedOn,
        marks: mark.marksObtained,
        absent: mark.isAbsent,
        maxMarks: examSchedule.maxMarks,
        passMarks: examSchedule.passMarks,
        withheldAt: result.withheldAt,
      })
      .from(mark)
      .innerJoin(examSchedule, eq(mark.scheduleId, examSchedule.scheduleId))
      .innerJoin(exam, eq(examSchedule.examId, exam.examId))
      .leftJoin(result, and(eq(result.examId, exam.examId), eq(result.enrollmentId, mark.enrollmentId)))
      .where(and(family, eq(examSchedule.isActive, 1), forEnrollments(mark.enrollmentId))),
    runner
      .select({ enrollmentId: result.enrollmentId, examId: exam.examId, kind: exam.kind, publishedOn: exam.publishedOn })
      .from(result)
      .innerJoin(exam, eq(result.examId, exam.examId))
      .where(and(family, eq(result.status, "not_permitted"), forEnrollments(result.enrollmentId))),
  ]);

  type Entry = LatestPaperMark & { key: string; enrollmentId: number; publishedOn: string };
  const entries: Entry[] = rows.map((r) => ({
    key: paperKey(r.enrollmentId, r),
    enrollmentId: r.enrollmentId,
    examId: r.examId,
    publishedOn: r.publishedOn ?? "",
    marks: n(r.marks),
    absent: r.absent === 1,
    maxMarks: r.maxMarks,
    passMarks: r.passMarks,
    notPermitted: false,
    withheld: r.withheldAt != null,
  }));
  if (kept.length) {
    const examIds = [...new Set(kept.map((k) => k.examId))];
    const [papers, regs] = await Promise.all([
      runner.select().from(examSchedule).where(and(inArray(examSchedule.examId, examIds), eq(examSchedule.isActive, 1))),
      runner
        .select({ enrollmentId: supplementaryRegistration.enrollmentId, scheduleId: supplementaryRegistration.scheduleId })
        .from(supplementaryRegistration)
        .innerJoin(examSchedule, eq(supplementaryRegistration.scheduleId, examSchedule.scheduleId))
        .where(and(inArray(examSchedule.examId, examIds), eq(supplementaryRegistration.status, "registered"))),
    ]);
    const regSet = new Set(regs.map((r) => `${r.enrollmentId}:${r.scheduleId}`));
    for (const k of kept) {
      for (const p of papers.filter((x) => x.examId === k.examId)) {
        if (k.kind === "supplementary" && !regSet.has(`${k.enrollmentId}:${p.scheduleId}`)) continue;
        entries.push({
          key: paperKey(k.enrollmentId, p),
          enrollmentId: k.enrollmentId,
          examId: k.examId,
          publishedOn: k.publishedOn ?? "",
          marks: null,
          absent: true,
          maxMarks: p.maxMarks,
          passMarks: p.passMarks,
          notPermitted: true,
          withheld: false,
        });
      }
    }
  }
  const passPct = await passPercentOf(runner, entries.map((en) => en.examId), entries.map((en) => en.enrollmentId));
  const out = new Map<string, Entry>();
  for (const x of entries) {
    const en = { ...x, passMarks: passMarksFor(x, passPct(x.examId, x.enrollmentId)) };
    const cur = out.get(en.key);
    if (cur && (cur.publishedOn > en.publishedOn || (cur.publishedOn === en.publishedOn && cur.examId > en.examId))) continue;
    out.set(en.key, en);
  }
  return out;
}

export type SupplementaryCandidate = RosterStudent & {
  scheduleId: number;
  courseCode: string;
  componentLabel: string;
  lastMarks: number | null;
  lastAbsent: boolean;
  lastNotPermitted: boolean;
  /** The latest result is withheld, so the student cannot register until it is released. */
  withheld: boolean;
  registered: boolean;
  invoiceId: number | null;
};

/** Students who failed or missed each paper of a supplementary exam's original, with their registration. */
export async function listSupplementaryCandidates(examId: number): Promise<SupplementaryCandidate[]> {
  const header = await getExamHeader(examId);
  if (!header || header.kind !== "supplementary" || !header.parentExamId) return [];
  const [papers, outcomes, regs] = await Promise.all([
    getExamPapers(examId),
    latestPaperOutcomes(db, header.parentExamId, null),
    db
      .select({ enrollmentId: supplementaryRegistration.enrollmentId, scheduleId: supplementaryRegistration.scheduleId, status: supplementaryRegistration.status, invoiceId: supplementaryRegistration.invoiceId })
      .from(supplementaryRegistration)
      .innerJoin(examSchedule, eq(supplementaryRegistration.scheduleId, examSchedule.scheduleId))
      .where(eq(examSchedule.examId, examId)),
  ]);
  const regBy = new Map(regs.map((r) => [`${r.enrollmentId}:${r.scheduleId}`, r]));
  const enrollmentIds = [...new Set([...outcomes.keys()].map((k) => Number(k.split(":")[0])))];
  if (enrollmentIds.length === 0) return [];
  const people = await db
    .select(rosterCols)
    .from(enrollment)
    .innerJoin(student, eq(enrollment.studentId, student.studentId))
    .where(inArray(enrollment.enrollmentId, enrollmentIds));
  const out: SupplementaryCandidate[] = [];
  for (const p of papers) {
    for (const person of people) {
      const o = outcomes.get(paperKey(person.enrollmentId, p));
      const reg = regBy.get(`${person.enrollmentId}:${p.scheduleId}`);
      const registered = reg?.status === "registered";
      if (!registered && (!o || !needsSupplementary(o))) continue;
      out.push({
        ...person,
        scheduleId: p.scheduleId,
        courseCode: p.courseCode,
        componentLabel: p.componentLabel,
        lastMarks: o?.marks ?? null,
        lastAbsent: o?.absent ?? false,
        lastNotPermitted: o?.notPermitted ?? false,
        withheld: o?.withheld ?? false,
        registered,
        invoiceId: reg?.invoiceId ?? null,
      });
    }
  }
  return out;
}

export async function registerSupplementary(input: {
  scheduleId: number;
  enrollmentId: number;
  allowedEnrollmentIds: number[] | null;
  actorUserId: number;
}): Promise<{ regId: number; fee: number; examId: number }> {
  if (input.allowedEnrollmentIds && !input.allowedEnrollmentIds.includes(input.enrollmentId)) throw new ExamError("Paper not found.");
  const config = await getExamConfig();
  return withTransaction(async (tx) => {
    const ps = await tx.select().from(examSchedule).where(eq(examSchedule.scheduleId, input.scheduleId)).limit(1).for("update");
    const p = ps[0];
    if (!p || p.isActive !== 1) throw new ExamError("Paper not found.");
    const e = (await tx.select().from(exam).where(eq(exam.examId, p.examId)).limit(1))[0];
    if (e.kind !== "supplementary" || !e.parentExamId) throw new ExamError("This is not a supplementary exam.");
    if (e.status !== "scheduled" || examStarted(e, todayKolkataIso())) throw new ExamError("Registration for this supplementary exam is closed.");
    const outcomes = await latestPaperOutcomes(tx, e.parentExamId, [input.enrollmentId]);
    const o = outcomes.get(paperKey(input.enrollmentId, p));
    if (!o || !needsSupplementary(o)) throw new ExamError("Only a paper that was failed or missed can be taken in the supplementary exam.");
    if (o.withheld) throw new ExamError("This student's result is withheld. Release it before registering for the supplementary exam.");
    const existing = await tx
      .select()
      .from(supplementaryRegistration)
      .where(and(eq(supplementaryRegistration.enrollmentId, input.enrollmentId), eq(supplementaryRegistration.scheduleId, p.scheduleId)))
      .limit(1)
      .for("update");
    if (existing[0]) throw new ExamError("Already registered for this paper.");
    const fee = config.supplementaryFeePerPaper;
    const ins = await tx.insert(supplementaryRegistration).values({
      enrollmentId: input.enrollmentId,
      scheduleId: p.scheduleId,
      status: "registered",
      fee: fee.toFixed(2),
      registeredBy: input.actorUserId,
    });
    const regId = Number(ins[0].insertId);
    if (fee > 0) {
      const c = (
        await tx
          .select({ code: course.code })
          .from(courseOffering)
          .innerJoin(curriculumCourse, eq(courseOffering.ccId, curriculumCourse.ccId))
          .innerJoin(course, eq(curriculumCourse.courseId, course.courseId))
          .where(eq(courseOffering.offeringId, p.offeringId))
          .limit(1)
      )[0];
      const invoiceId = await chargeExamFee(tx, {
        enrollmentId: input.enrollmentId,
        amount: fee,
        description: `Supplementary exam fee — ${c?.code ?? "paper"} (${e.name})`,
        referenceId: regId,
        feeHeadName: config.feeHeadName,
        actorUserId: input.actorUserId,
      });
      await tx.update(supplementaryRegistration).set({ invoiceId }).where(eq(supplementaryRegistration.regId, regId));
    }
    await recordAudit(
      {
        userId: input.actorUserId,
        action: "exams.supplementary.register",
        entityName: "supplementary_registration",
        entityId: regId,
        newValue: { enrollmentId: input.enrollmentId, scheduleId: p.scheduleId, fee },
      },
      tx,
    );
    return { regId, fee, examId: e.examId };
  });
}

// ---- Marksheets --------------------------------------------------------------

export async function issueMarksheets(input: { examId: number; actorUserId: number }): Promise<{ issued: number }> {
  const config = await getExamConfig();
  const today = todayKolkataIso();
  const year = Number(today.slice(0, 4));
  return withTransaction(async (tx) => {
    const e = (await tx.select().from(exam).where(eq(exam.examId, input.examId)).limit(1).for("update"))[0];
    if (!e) throw new ExamError("Exam not found.");
    if (e.kind === "internal") throw new ExamError("Marksheets are issued for final and supplementary exams.");
    if (e.status !== "published") throw new ExamError("Publish the results first.");
    const pending = await tx
      .select({ resultId: result.resultId })
      .from(result)
      .leftJoin(marksheet, eq(marksheet.resultId, result.resultId))
      // Not for absent or not-permitted students, nor while a result is withheld (same rule as resultGetsMarksheet).
      .where(
        and(
          eq(result.examId, e.examId),
          isNull(marksheet.marksheetId),
          notInArray(result.status, ["absent", "not_permitted"]),
          isNull(result.withheldAt),
        ),
      )
      .orderBy(asc(result.resultId));
    if (pending.length === 0) throw new ExamError("Every result that gets a marksheet already has one (none for absent, not permitted or withheld results).");
    const serials = await tx.select({ serialNo: marksheet.serialNo }).from(marksheet).for("update");
    const used = new Set(serials.map((s) => s.serialNo.toUpperCase()));
    let seq = serials.length + 1;
    for (const r of pending) {
      let serial = formatSerial(config.marksheetPattern, year, seq);
      while (used.has(serial.toUpperCase())) {
        seq += 1;
        serial = formatSerial(config.marksheetPattern, year, seq);
      }
      used.add(serial.toUpperCase());
      seq += 1;
      await tx.insert(marksheet).values({ resultId: r.resultId, serialNo: serial, issuedOn: today, issuedBy: input.actorUserId });
    }
    await recordAudit(
      { userId: input.actorUserId, action: "exams.marksheet.issue", entityName: "exam", entityId: e.examId, newValue: { issued: pending.length } },
      tx,
    );
    return { issued: pending.length };
  });
}

export type MarksheetView = {
  marksheetId: number;
  serialNo: string;
  issuedOn: string | null;
  revisedOn: string | null;
  header: ExamHeader;
  student: RosterStudent & { photoUrl: string | null; councilEnrollmentNo: string | null; fatherName: string | null };
  enrollmentId: number;
  examRoll: string | null;
  total: number;
  max: number;
  pct: number;
  grade: string | null;
  status: string;
  /** The result is withheld: students cannot open the marksheet; staff see a warning. */
  withheld: { reason: string | null; at: string } | null;
  lines: { scheduleId: number; courseCode: string; courseTitle: string; componentLabel: string; maxMarks: number; passMarks: number; marks: number | null; absent: boolean; outcome: PaperOutcome }[];
};

export async function getMarksheetView(marksheetId: number): Promise<MarksheetView | null> {
  const rows = await db
    .select({
      marksheetId: marksheet.marksheetId,
      serialNo: marksheet.serialNo,
      issuedOn: marksheet.issuedOn,
      revisedOn: marksheet.revisedOn,
      examId: result.examId,
      enrollmentId: result.enrollmentId,
      total: result.totalMarks,
      max: result.maxMarks,
      pct: result.percentage,
      grade: gradeScale.grade,
      status: result.status,
      withheldReason: result.withheldReason,
      withheldAt: result.withheldAt,
    })
    .from(marksheet)
    .innerJoin(result, eq(marksheet.resultId, result.resultId))
    .leftJoin(gradeScale, eq(result.gradeId, gradeScale.gradeId))
    .where(eq(marksheet.marksheetId, marksheetId))
    .limit(1);
  const ms = rows[0];
  if (!ms) return null;
  const header = await getExamHeader(ms.examId);
  if (!header || header.status !== "published") return null;
  const st = await db
    .select({ ...rosterCols, photoUrl: student.photoUrl, councilEnrollmentNo: student.councilEnrollmentNo, fatherName: student.fatherName })
    .from(enrollment)
    .innerJoin(student, eq(enrollment.studentId, student.studentId))
    .where(eq(enrollment.enrollmentId, ms.enrollmentId))
    .limit(1);
  const papers = await getExamPapers(ms.examId);
  const marks = papers.length
    ? await db.select().from(mark).where(and(eq(mark.enrollmentId, ms.enrollmentId), inArray(mark.scheduleId, papers.map((p) => p.scheduleId))))
    : [];
  const byPaper = new Map(marks.map((m) => [m.scheduleId, m]));
  const pct = (await passPercentOf(db, [ms.examId], [ms.enrollmentId]))(ms.examId, ms.enrollmentId);
  const lines = papers
    .filter((p) => byPaper.has(p.scheduleId))
    .map((p) => {
      const m = byPaper.get(p.scheduleId)!;
      const pm = { marks: n(m.marksObtained), absent: m.isAbsent === 1, maxMarks: p.maxMarks, passMarks: passMarksFor(p, pct) };
      return { scheduleId: p.scheduleId, courseCode: p.courseCode, courseTitle: p.courseTitle, componentLabel: p.componentLabel, maxMarks: p.maxMarks, passMarks: pm.passMarks, marks: pm.marks, absent: pm.absent, outcome: paperOutcome(pm) };
    });
  return {
    marksheetId: ms.marksheetId,
    serialNo: ms.serialNo,
    issuedOn: ms.issuedOn,
    revisedOn: ms.revisedOn,
    header,
    student: st[0],
    enrollmentId: ms.enrollmentId,
    examRoll: (await examRolls(ms.examId, db, [ms.enrollmentId])).get(ms.enrollmentId) ?? null,
    total: Number(ms.total ?? 0),
    max: Number(ms.max ?? 0),
    pct: Number(ms.pct ?? 0),
    grade: ms.grade,
    status: ms.status,
    withheld: ms.withheldAt != null ? { reason: ms.withheldReason, at: ms.withheldAt } : null,
    lines,
  };
}

/** Which enrollment a marksheet belongs to (for access checks). */
export async function getMarksheetEnrollment(marksheetId: number): Promise<number | null> {
  const r = await db
    .select({ enrollmentId: result.enrollmentId })
    .from(marksheet)
    .innerJoin(result, eq(marksheet.resultId, result.resultId))
    .where(eq(marksheet.marksheetId, marksheetId))
    .limit(1);
  return r[0]?.enrollmentId ?? null;
}

// ---- Year results (docbook parts 6 and 7) ------------------------------------------

export type StudentYearResult = {
  yearNo: number;
  ayLabel: string | null;
  batchName: string | null;
  result: YearResult;
  /** Every published mark of the year, also those a later exam replaced. */
  marks: PublishedMark[];
};

/** The results of the years a student has studied; with `wholeCourse` also the years still to come. */
export async function getYearResultsForStudent(studentId: number, options: { wholeCourse?: boolean } = {}): Promise<StudentYearResult[]> {
  const enrs = await db
    .select({
      enrollmentId: enrollment.enrollmentId,
      yearNo: enrollment.yearNo,
      programmeId: batch.programmeId,
      batchName: batch.name,
      ayLabel: academicYear.label,
    })
    .from(enrollment)
    .innerJoin(batch, eq(enrollment.batchId, batch.batchId))
    .innerJoin(academicYear, eq(enrollment.ayId, academicYear.ayId))
    .where(eq(enrollment.studentId, studentId))
    .orderBy(asc(enrollment.yearNo), asc(enrollment.enrollmentId));
  if (enrs.length === 0) return [];
  const programmeId = enrs[enrs.length - 1].programmeId;
  const studied = [...new Set(enrs.map((e) => e.yearNo))];

  const [ccRows, markRows, grades, divisions] = await Promise.all([
    db
      .select({
        ccId: curriculumCourse.ccId,
        yearNo: curriculumCourse.yearNo,
        courseId: course.courseId,
        code: course.code,
        title: course.title,
        componentId: assessmentComponent.componentId,
        label: examType.name,
        maxMarks: assessmentComponent.maxMarks,
        passMarks: assessmentComponent.passMarks,
      })
      .from(curriculumCourse)
      .innerJoin(course, eq(curriculumCourse.courseId, course.courseId))
      .innerJoin(assessmentComponent, and(eq(assessmentComponent.ccId, curriculumCourse.ccId), eq(assessmentComponent.isActive, 1)))
      .innerJoin(examType, eq(assessmentComponent.examTypeId, examType.examTypeId))
      .where(and(eq(curriculumCourse.programmeId, programmeId), options.wholeCourse ? undefined : inArray(curriculumCourse.yearNo, studied), eq(curriculumCourse.isActive, 1)))
      .orderBy(asc(curriculumCourse.sortOrder), asc(course.code), asc(assessmentComponent.sortOrder)),
    db
      .select({
        enrollmentId: mark.enrollmentId,
        courseId: curriculumCourse.courseId,
        yearNo: curriculumCourse.yearNo,
        scheduleId: examSchedule.scheduleId,
        componentId: examSchedule.componentId,
        examId: exam.examId,
        examName: exam.name,
        kind: exam.kind,
        publishedOn: exam.publishedOn,
        marks: mark.marksObtained,
        absent: mark.isAbsent,
        maxMarks: examSchedule.maxMarks,
        passMarks: examSchedule.passMarks,
      })
      .from(mark)
      .innerJoin(examSchedule, eq(mark.scheduleId, examSchedule.scheduleId))
      .innerJoin(exam, eq(examSchedule.examId, exam.examId))
      .innerJoin(courseOffering, eq(examSchedule.offeringId, courseOffering.offeringId))
      .innerJoin(curriculumCourse, eq(courseOffering.ccId, curriculumCourse.ccId))
      .leftJoin(result, and(eq(result.examId, exam.examId), eq(result.enrollmentId, mark.enrollmentId)))
      .where(
        and(
          inArray(mark.enrollmentId, enrs.map((e) => e.enrollmentId)),
          eq(exam.status, "published"),
          eq(examSchedule.isActive, 1),
          isNotNull(examSchedule.componentId),
          // A withheld result is not declared: its marks count only once it is released.
          isNull(result.withheldAt),
        ),
      ),
    getGradeScale(),
    getDivisionRules(),
  ]);
  const years = [...new Set([...studied, ...ccRows.map((r) => r.yearNo)])].sort((a, b) => a - b);
  const own = enrs[enrs.length - 1].enrollmentId;
  const [totals, passPct, now] = await Promise.all([
    internalPartsOfPapers(db, [...new Set(markRows.map((m) => m.scheduleId))]),
    passPercentOf(db, markRows.map((m) => m.examId), markRows.map((m) => m.enrollmentId)),
    passPercents(db, [own]),
  ]);

  return years.map((yearNo) => {
    const courses = new Map<number, YearCourse & { components: YearCourse["components"][number][] }>();
    for (const r of ccRows.filter((x) => x.yearNo === yearNo)) {
      const c = courses.get(r.courseId) ?? { courseId: r.courseId, code: r.code, title: r.title, components: [] };
      c.components.push({ componentId: r.componentId, label: r.label, maxMarks: r.maxMarks, passMarks: passMarksFor(r, now.get(own) ?? null) });
      courses.set(r.courseId, c);
    }
    const marks: PublishedMark[] = markRows
      .filter((m) => m.yearNo === yearNo && m.componentId != null)
      .map((m) => ({
        courseId: m.courseId,
        componentId: m.componentId!,
        internalId: totals.get(m.scheduleId)?.componentId ?? null,
        examId: m.examId,
        examName: m.examName,
        kind: m.kind,
        publishedOn: m.publishedOn ?? "",
        marks: n(m.marks),
        absent: m.absent === 1,
        maxMarks: m.maxMarks,
        passMarks: passMarksFor(m, passPct(m.examId, m.enrollmentId)),
      }));
    const last = [...enrs].reverse().find((e) => e.yearNo === yearNo);
    return {
      yearNo,
      ayLabel: last?.ayLabel ?? null,
      batchName: last?.batchName ?? null,
      result: buildYearResult({ courses: [...courses.values()], marks, bands: grades.items, divisions: divisions.items }),
      marks,
    };
  });
}

// ---- Student self-service ----------------------------------------------------

export type StudentExamPaperLine = ExamPaper & {
  markId: number | null;
  marks: number | null;
  absent: boolean;
  outcome: PaperOutcome;
  request: { requestId: number; status: string; typeLabel: string; newMarks: number | null } | null;
};

export type StudentExamOverview = {
  student: { studentId: number; name: string; admissionNo: string };
  enrollmentIds: number[];
  upcoming: {
    header: ExamHeader;
    papers: ExamPaper[];
    hallTicket: { applies: boolean; issued: boolean; blockReason: string | null } ;
    enrollmentId: number;
    examRoll: string | null;
  }[];
  results: {
    header: ExamHeader;
    enrollmentId: number;
    total: number;
    max: number;
    pct: number;
    grade: string | null;
    status: string;
    failedPapers: number;
    /** Set when the exam cell withheld this result; marks, grade and outcome are then not given. */
    withheldReason: string | null;
    examRoll: string | null;
    marksheetId: number | null;
    reevaluation: { open: boolean; closesOn: string | null };
    papers: StudentExamPaperLine[];
  }[];
  supplementary: {
    header: ExamHeader;
    papers: (ExamPaper & { enrollmentId: number; registered: boolean; lastMarks: number | null; lastAbsent: boolean; lastNotPermitted: boolean })[];
  }[];
  reevaluationTypes: ReevaluationTypeOption[];
  supplementaryFee: number;
};

export async function getStudentForUser(userId: number) {
  const st = await db
    .select({ studentId: student.studentId, name: student.name, admissionNo: student.admissionNo })
    .from(student)
    .where(eq(student.userId, userId))
    .limit(1);
  if (!st[0]) return null;
  const enrs = await db
    .select({ enrollmentId: enrollment.enrollmentId, batchId: enrollment.batchId, ayId: enrollment.ayId, yearNo: enrollment.yearNo, status: enrollment.status })
    .from(enrollment)
    .where(eq(enrollment.studentId, st[0].studentId))
    .orderBy(desc(enrollment.enrollmentId));
  return { ...st[0], enrollments: enrs };
}

export async function getStudentExamOverview(userId: number): Promise<StudentExamOverview | null> {
  const me = await getStudentForUser(userId);
  if (!me) return null;
  const enrollmentIds = me.enrollments.map((e) => e.enrollmentId);
  const [config, types] = await Promise.all([getExamConfig(), getReevaluationTypes()]);
  const today = todayKolkataIso();
  const out: StudentExamOverview = {
    student: { studentId: me.studentId, name: me.name, admissionNo: me.admissionNo },
    enrollmentIds,
    upcoming: [],
    results: [],
    supplementary: [],
    reevaluationTypes: types,
    supplementaryFee: config.supplementaryFeePerPaper,
  };
  if (enrollmentIds.length === 0) return out;

  // Upcoming: regular exams of the student's batch/year, and supplementary exams they registered for.
  const regs = await db
    .select({ scheduleId: supplementaryRegistration.scheduleId, enrollmentId: supplementaryRegistration.enrollmentId, examId: examSchedule.examId })
    .from(supplementaryRegistration)
    .innerJoin(examSchedule, eq(supplementaryRegistration.scheduleId, examSchedule.scheduleId))
    .where(and(inArray(supplementaryRegistration.enrollmentId, enrollmentIds), eq(supplementaryRegistration.status, "registered")));
  const regSchedules = new Set(regs.map((r) => r.scheduleId));
  const scopeConds = me.enrollments
    .filter((e) => e.status === "active")
    .map((e) => and(eq(exam.batchId, e.batchId), eq(exam.ayId, e.ayId), or(isNull(exam.yearNo), eq(exam.yearNo, e.yearNo)), ne(exam.kind, "supplementary")));
  const regExamIds = [...new Set(regs.map((r) => r.examId))];
  if (regExamIds.length) scopeConds.push(and(inArray(exam.examId, regExamIds)));
  if (scopeConds.length) {
    const upcoming = await orNone(
      headerQuery(db)
        .where(and(inArray(exam.status, ["scheduled", "ongoing"]), or(...scopeConds)))
        .orderBy(asc(exam.startDate), asc(exam.examId)),
    );
    for (const h0 of upcoming) {
      const h = asHeader(h0);
      const enrollmentId =
        h.kind === "supplementary"
          ? regs.find((r) => r.examId === h.examId)!.enrollmentId
          : me.enrollments.find((e) => e.status === "active" && e.batchId === h.batchId && e.ayId === h.ayId)!.enrollmentId;
      let papers = await getExamPapers(h.examId);
      if (h.kind === "supplementary") papers = papers.filter((p) => regSchedules.has(p.scheduleId));
      const t = await db
        .select()
        .from(hallTicket)
        .where(and(eq(hallTicket.examId, h.examId), eq(hallTicket.enrollmentId, enrollmentId)))
        .limit(1);
      out.upcoming.push({
        header: h,
        papers: papers.sort(inOrder),
        enrollmentId,
        examRoll: (await examRolls(h.examId, db, [enrollmentId])).get(enrollmentId) ?? null,
        hallTicket: {
          applies: h.hallTickets,
          issued: t[0]?.isEligible === 1,
          blockReason: t[0] && t[0].isEligible !== 1 ? t[0].blockReason : null,
        },
      });
    }
  }

  // Published results.
  const resRows = await db
    .select({
      examId: result.examId,
      enrollmentId: result.enrollmentId,
      total: result.totalMarks,
      max: result.maxMarks,
      pct: result.percentage,
      grade: gradeScale.grade,
      status: result.status,
      failedPapers: result.failedPapers,
      withheldAt: result.withheldAt,
      withheldReason: result.withheldReason,
      marksheetId: marksheet.marksheetId,
    })
    .from(result)
    .innerJoin(exam, eq(result.examId, exam.examId))
    .leftJoin(gradeScale, eq(result.gradeId, gradeScale.gradeId))
    .leftJoin(marksheet, eq(marksheet.resultId, result.resultId))
    .where(and(inArray(result.enrollmentId, enrollmentIds), eq(exam.status, "published")))
    .orderBy(desc(exam.publishedOn), desc(exam.examId));
  const requests = await loadReevaluations(and(inArray(reevaluationRequest.enrollmentId, enrollmentIds)));
  for (const r of resRows) {
    const h = await getExamHeader(r.examId);
    if (!h) continue;
    if (r.withheldAt != null) {
      // Nothing of a withheld result reaches the student: no marks, grade, outcome or marksheet.
      out.results.push({
        header: h,
        enrollmentId: r.enrollmentId,
        total: 0,
        max: 0,
        pct: 0,
        grade: null,
        status: "withheld",
        failedPapers: 0,
        withheldReason: r.withheldReason ?? "On hold.",
        examRoll: null,
        marksheetId: null,
        reevaluation: { open: false, closesOn: null },
        papers: [],
      });
      continue;
    }
    const papers = await getExamPapers(r.examId);
    const marks = papers.length
      ? await db.select().from(mark).where(and(eq(mark.enrollmentId, r.enrollmentId), inArray(mark.scheduleId, papers.map((p) => p.scheduleId))))
      : [];
    const byPaper = new Map(marks.map((m) => [m.scheduleId, m]));
    const pct = (await passPercentOf(db, [r.examId], [r.enrollmentId]))(r.examId, r.enrollmentId);
    const lines: StudentExamPaperLine[] = papers
      .filter((p) => byPaper.has(p.scheduleId))
      .map((p) => {
        const m = byPaper.get(p.scheduleId)!;
        const pm = { marks: n(m.marksObtained), absent: m.isAbsent === 1, maxMarks: p.maxMarks, passMarks: passMarksFor(p, pct) };
        const req = requests.find((q) => q.markId === m.markId);
        return {
          ...p,
          passMarks: pm.passMarks,
          markId: m.markId,
          marks: pm.marks,
          absent: pm.absent,
          outcome: paperOutcome(pm),
          request: req ? { requestId: req.requestId, status: req.status, typeLabel: req.typeLabel, newMarks: req.newMarks } : null,
        };
      });
    out.results.push({
      header: h,
      enrollmentId: r.enrollmentId,
      total: Number(r.total ?? 0),
      max: Number(r.max ?? 0),
      pct: Number(r.pct ?? 0),
      grade: r.grade,
      status: r.status,
      failedPapers: r.failedPapers,
      withheldReason: null,
      examRoll: (await examRolls(h.examId, db, [r.enrollmentId])).get(r.enrollmentId) ?? null,
      marksheetId: r.marksheetId,
      reevaluation: kindAllowsReevaluation(h.kind) && r.status !== "not_permitted"
        ? reevaluationWindow({ publishedOn: h.publishedOn, windowDays: config.reevaluationWindowDays, today })
        : { open: false, closesOn: null },
      papers: lines,
    });
  }

  // Supplementary exams open for registration where the student has a failed or missed paper.
  const finals = [...new Set(out.results.filter((r) => r.header.kind === "final").map((r) => r.header.examId))];
  if (finals.length) {
    const supps = await headerQuery(db)
      .where(and(eq(exam.kind, "supplementary"), eq(exam.status, "scheduled"), inArray(exam.parentExamId, finals)))
      .orderBy(asc(exam.examId));
    for (const s0 of supps) {
      const s = asHeader(s0);
      // Registration ends when the first paper is written.
      if (examStarted(s, today)) continue;
      const outcomes = await latestPaperOutcomes(db, s.parentExamId!, enrollmentIds);
      const papers = await getExamPapers(s.examId);
      const lines: StudentExamOverview["supplementary"][number]["papers"] = [];
      for (const p of papers) {
        for (const enrollmentId of enrollmentIds) {
          const o = outcomes.get(paperKey(enrollmentId, p));
          const registered = regs.some((r) => r.scheduleId === p.scheduleId && r.enrollmentId === enrollmentId);
          if (!registered && (!o || o.withheld || !needsSupplementary(o))) continue;
          lines.push({
            ...p,
            enrollmentId,
            registered,
            lastMarks: o?.marks ?? null,
            lastAbsent: o?.absent ?? false,
            lastNotPermitted: o?.notPermitted ?? false,
          });
        }
      }
      if (lines.length) out.supplementary.push({ header: s, papers: lines });
    }
  }
  return out;
}

/** Small summary for the student dashboard card. */
export async function getStudentExamCard(userId: number): Promise<{
  next: { examId: number; name: string; date: string | null; hallTicket: boolean | null } | null;
  latest: { examId: number; name: string; status: string; pct: number; grade: string | null } | null;
  supplementaryOpen: number;
} | null> {
  const me = await getStudentForUser(userId);
  if (!me || me.enrollments.length === 0) return null;
  const ids = me.enrollments.map((e) => e.enrollmentId);
  const active = me.enrollments.find((e) => e.status === "active");
  const [nextRows, latestRows] = await Promise.all([
    active
      ? orNone(db
          .select({ examId: exam.examId, name: exam.name, kind: exam.kind, startDate: exam.startDate, hallTicket: examOption.hallTicket })
          .from(exam)
          .leftJoin(examOption, eq(examOption.examId, exam.examId))
          .where(
            and(
              eq(exam.batchId, active.batchId),
              eq(exam.ayId, active.ayId),
              or(isNull(exam.yearNo), eq(exam.yearNo, active.yearNo)),
              ne(exam.kind, "supplementary"),
              inArray(exam.status, ["scheduled", "ongoing"]),
            ),
          )
          .orderBy(asc(exam.startDate), asc(exam.examId))
          .limit(1))
      : Promise.resolve([]),
    db
      .select({ examId: exam.examId, name: exam.name, status: result.status, pct: result.percentage, grade: gradeScale.grade, withheldAt: result.withheldAt })
      .from(result)
      .innerJoin(exam, eq(result.examId, exam.examId))
      .leftJoin(gradeScale, eq(result.gradeId, gradeScale.gradeId))
      .where(and(inArray(result.enrollmentId, ids), eq(exam.status, "published")))
      .orderBy(desc(exam.publishedOn), desc(exam.examId))
      .limit(1),
  ]);
  let next = null;
  if (nextRows[0] && active) {
    const t = hasHallTickets(nextRows[0])
      ? await db
          .select({ ok: hallTicket.isEligible })
          .from(hallTicket)
          .where(and(eq(hallTicket.examId, nextRows[0].examId), eq(hallTicket.enrollmentId, active.enrollmentId)))
          .limit(1)
      : null;
    next = {
      examId: nextRows[0].examId,
      name: nextRows[0].name,
      date: nextRows[0].startDate,
      hallTicket: t == null ? null : t[0]?.ok === 1,
    };
  }
  const supp = await db
    .select({ c: sql<number>`COUNT(DISTINCT ${exam.examId})` })
    .from(exam)
    .innerJoin(result, and(eq(result.examId, exam.parentExamId), inArray(result.enrollmentId, ids)))
    .where(and(eq(exam.kind, "supplementary"), eq(exam.status, "scheduled"), ne(result.status, "pass"), isNull(result.withheldAt)));
  return {
    next,
    latest: latestRows[0]
      ? latestRows[0].withheldAt != null
        ? { examId: latestRows[0].examId, name: latestRows[0].name, status: "withheld", pct: 0, grade: null }
        : { examId: latestRows[0].examId, name: latestRows[0].name, status: latestRows[0].status, pct: Number(latestRows[0].pct ?? 0), grade: latestRows[0].grade }
      : null,
    supplementaryOpen: Number(supp[0]?.c ?? 0),
  };
}

