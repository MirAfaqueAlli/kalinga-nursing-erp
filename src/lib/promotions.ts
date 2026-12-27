import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";

import { db, withTransaction, type Tx } from "@/db";
import { academicYear, batch, enrollment, programme, section, student } from "@/db/schema";
import { getShortageList } from "@/lib/attendance";
import { recordAudit } from "@/lib/audit";
import { getDues, tryAutoAssignDefaultFeePlanForEnrollment } from "@/lib/billing";
import { getYearResultsForStudent } from "@/lib/exams";
import { getMaster } from "@/lib/masters";
import {
  decisionError,
  enrollmentChangeFor,
  hasLeftCollege,
  nextAcademicYear,
  PROMOTION_PROBLEMS,
  sectionOverfilled,
  promotionProblems,
  suggestedDecision,
  type PromotionDecision,
  type PromotionProblem,
} from "@/lib/promotion-rules";
import { createLeaveBalances } from "@/lib/student-leave";

/** A refusal to show to the user; nothing was changed. */
export class PromotionError extends Error {}

export type PromotionStudent = {
  enrollmentId: number;
  studentId: number;
  name: string;
  photoUrl: string | null;
  /** Dropped or passed out already: nothing can be decided. */
  hasLeft: boolean;
  admissionNo: string;
  rollNo: string | null;
  yearNo: number;
  sectionId: number | null;
  sectionName: string | null;
  resultStatus: "pass" | "fail" | "incomplete";
  resultPct: number | null;
  failedCourses: string[];
  missingComponents: number;
  attendancePct: number | null;
  attendanceShort: boolean;
  totalDue: number;
  /** Whether any fee was charged this year. */
  billed: boolean;
  /** The viewer may not see fees. */
  feesHidden?: boolean;
  /** Why a person should look before moving the student on; empty = ready. */
  problems: PromotionProblem[];
  suggested: PromotionDecision;
};

/** Everything needed to decide a batch's year end: students with result, attendance and dues. */
export async function getPromotionSheet(batchId: number, fromAyId: number) {
  const [batchRows, years, sections, rows] = await Promise.all([
    db
      .select({ name: batch.name, programmeName: programme.name, durationYears: programme.durationYears })
      .from(batch)
      .innerJoin(programme, eq(batch.programmeId, programme.programmeId))
      .where(eq(batch.batchId, batchId))
      .limit(1),
    db.select().from(academicYear),
    db
      .select({ sectionId: section.sectionId, name: section.name, capacity: section.capacity })
      .from(section)
      .where(and(eq(section.batchId, batchId), eq(section.isActive, 1)))
      .orderBy(asc(section.name)),
    db
      .select({
        enrollmentId: enrollment.enrollmentId,
        studentId: student.studentId,
        name: student.name,
        photoUrl: student.photoUrl,
        studentStatus: student.status,
        admissionNo: student.admissionNo,
        rollNo: enrollment.rollNo,
        yearNo: enrollment.yearNo,
        sectionId: enrollment.sectionId,
        sectionName: section.name,
      })
      .from(enrollment)
      .innerJoin(student, eq(enrollment.studentId, student.studentId))
      .leftJoin(section, eq(enrollment.sectionId, section.sectionId))
      .where(and(eq(enrollment.batchId, batchId), eq(enrollment.ayId, fromAyId), eq(enrollment.status, "active")))
      .orderBy(asc(enrollment.yearNo), asc(enrollment.rollNo), asc(student.name)),
  ]);
  const fromAy = years.find((y) => y.ayId === fromAyId);
  if (batchRows.length === 0 || !fromAy) return null;
  const b = batchRows[0];
  const toAy = nextAcademicYear(years, fromAyId);

  const attendance = rows.length
    ? new Map(
        (await getShortageList({ ayId: fromAyId, batchId, includeAll: true })).students.map((s) => [s.enrollmentId, s]),
      )
    : new Map<number, never>();

  const students: PromotionStudent[] = await Promise.all(
    rows.map(async ({ studentStatus, ...r }) => {
      const [results, dues] = await Promise.all([getYearResultsForStudent(r.studentId), getDues(r.enrollmentId)]);
      const year = results.find((y) => y.yearNo === r.yearNo)?.result;
      const att = attendance.get(r.enrollmentId);
      const resultStatus = year?.status ?? "incomplete";
      const hasLeft = hasLeftCollege(studentStatus);
      const attendanceShort = att ? !att.isEligible : false;
      const problems = promotionProblems({ resultStatus, attendanceShort, totalDue: dues.totalDue });
      return {
        ...r,
        hasLeft,
        resultStatus,
        resultPct: year?.pct ?? null,
        failedCourses: year?.courses.filter((c) => c.status === "fail").map((c) => c.code) ?? [],
        missingComponents: year?.missingComponents ?? 0,
        attendancePct: att?.overallPercentage ?? null,
        attendanceShort,
        totalDue: dues.totalDue,
        billed: dues.invoiceId !== null,
        problems,
        suggested: hasLeft
          ? "hold"
          : suggestedDecision({
              problems,
              yearNo: r.yearNo,
              durationYears: b.durationYears,
              hasNextYear: toAy !== null,
            }),
      };
    }),
  );

  return {
    batchName: b.name,
    programmeName: b.programmeName,
    durationYears: b.durationYears,
    fromAy: { ayId: fromAy.ayId, label: fromAy.label, startDate: fromAy.startDate, endDate: fromAy.endDate },
    toAy: toAy ? { ayId: toAy.ayId, label: toAy.label } : null,
    sections,
    students,
  };
}

/**
 * The list for somebody who may not see fees: that the Accountant should be asked
 * stays, how much is unpaid does not leave the server.
 */
export function withoutFees(students: PromotionStudent[]): PromotionStudent[] {
  return students.map((s) => ({ ...s, totalDue: 0, billed: false, feesHidden: true }));
}

export type PromotionChoice = {
  decision: PromotionDecision;
  /** Section for the new enrollment; null = no section. */
  sectionId: number | null;
};

/**
 * Applies year-end decisions to a batch, all or nothing. The batch row is
 * locked first, before any read, so two people (or a double click) cannot
 * process the same students twice: the second run sees them already moved.
 * Active students of the batch without a choice are left as they are.
 */
export async function applyPromotions(params: {
  batchId: number;
  fromAyId: number;
  /** The target year the user saw; refused if it is no longer the next one. */
  expectedToAyId: number | null;
  choices: ReadonlyMap<number, PromotionChoice>;
  actorUserId: number;
  /**
   * Set when the actor may promote only batches they coordinate: the batch
   * must still have this staff member as coordinator once it is locked.
   */
  coordinatorStaffId?: number | null;
}) {
  const { batchId, fromAyId, choices, actorUserId } = params;
  const statusIds = new Map((await getMaster("enrollment_status")).map((s) => [s.code, s.valueId]));
  const status = (code: string) => ({ status: code, statusId: statusIds.get(code) ?? null });

  // For the audit log: who was moved on although something still needed checking.
  const sheet = await getPromotionSheet(batchId, fromAyId);
  const problemsOf = new Map(sheet?.students.map((s) => [s.enrollmentId, s.problems]));
  const overridden = (enrollmentId: number) => {
    const problems = problemsOf.get(enrollmentId) ?? [];
    return problems.length > 0 ? { movedDespite: problems.map((p) => PROMOTION_PROBLEMS[p]) } : {};
  };

  return withTransaction(async (tx) => {
    const locked = await tx
      .select({ programmeId: batch.programmeId, coordinatorStaffId: batch.coordinatorStaffId })
      .from(batch)
      .where(eq(batch.batchId, batchId))
      .for("update");
    if (locked.length === 0) throw new PromotionError("Batch not found.");
    if (params.coordinatorStaffId !== undefined && (params.coordinatorStaffId == null || locked[0].coordinatorStaffId !== params.coordinatorStaffId)) {
      throw new PromotionError("You can do this only for batches you coordinate.");
    }

    const rows = await tx
      .select()
      .from(enrollment)
      .where(and(eq(enrollment.batchId, batchId), eq(enrollment.ayId, fromAyId), eq(enrollment.status, "active")))
      .orderBy(asc(enrollment.enrollmentId))
      .for("update");

    const [prog] = await tx
      .select({ durationYears: programme.durationYears })
      .from(programme)
      .where(eq(programme.programmeId, locked[0].programmeId));
    const years = await tx.select().from(academicYear);
    const sections = await tx.select().from(section).where(eq(section.batchId, batchId));
    if (!years.some((y) => y.ayId === fromAyId)) throw new PromotionError("Academic year not found.");
    const toAy = nextAcademicYear(years, fromAyId);
    if ((toAy?.ayId ?? null) !== params.expectedToAyId) {
      throw new PromotionError("The next academic year has changed since this list was opened. Load the list again.");
    }

    const decided = rows.flatMap((en) => {
      const choice = choices.get(en.enrollmentId);
      return choice && choice.decision !== "hold" ? [{ en, ...choice }] : [];
    });
    const counts = { promoted: 0, detained: 0, completed: 0, held: rows.length - decided.length, skipped: 0 };
    if (decided.length === 0) return counts;

    const studentIds = decided.map((d) => d.en.studentId);
    const people = await tx
      .select({ studentId: student.studentId, name: student.name, status: student.status })
      .from(student)
      .where(inArray(student.studentId, studentIds))
      .for("update");
    const names = new Map(people.map((s) => [s.studentId, s.name]));
    const statusOf = new Map(people.map((s) => [s.studentId, s.status]));
    const alreadyEnrolled = new Set(
      toAy
        ? (
            await tx
              .select({ studentId: enrollment.studentId })
              .from(enrollment)
              .where(and(inArray(enrollment.studentId, studentIds), eq(enrollment.ayId, toAy.ayId)))
          ).map((e) => e.studentId)
        : [],
    );

    // Check every row before changing any, so a refusal leaves the batch untouched.
    for (const { en, decision, sectionId } of decided) {
      if (hasLeftCollege(statusOf.get(en.studentId) ?? "")) {
        throw new PromotionError(`${names.get(en.studentId) ?? "Student"} has already left. Load the list again.`);
      }
      const problem = decisionError({
        decision,
        yearNo: en.yearNo,
        durationYears: prog?.durationYears ?? 0,
        hasNextYear: toAy !== null,
      });
      if (problem) throw new PromotionError(`${names.get(en.studentId) ?? "Student"}: ${problem}`);
      if (decision !== "complete" && sectionId !== null && !sections.some((s) => s.sectionId === sectionId && s.isActive === 1)) {
        throw new PromotionError(`${names.get(en.studentId) ?? "Student"}: choose an active section of this batch.`);
      }
    }

    const countBySection = async () =>
      new Map(
        (
          await tx
            .select({ sectionId: enrollment.sectionId, n: sql<number>`COUNT(*)` })
            .from(enrollment)
            .where(and(eq(enrollment.batchId, batchId), eq(enrollment.status, "active")))
            .groupBy(enrollment.sectionId)
        ).map((r) => [r.sectionId, Number(r.n)]),
      );
    const before = await countBySection();

    const changes: Array<{
      enrollmentId: number;
      student: string;
      decision: PromotionDecision;
      newEnrollmentId: number | null;
      movedDespite?: string[];
    }> = [];
    for (const { en, decision, sectionId } of decided) {
      if (decision === "complete") {
        await tx.update(enrollment).set(status("passed_out")).where(eq(enrollment.enrollmentId, en.enrollmentId));
        // The student record follows, so they stop counting as a current student (and can become an alumnus).
        await tx.update(student).set({ status: "passed_out" }).where(eq(student.studentId, en.studentId));
        await recordAudit(
          {
            userId: actorUserId,
            action: "student.update",
            entityName: "student",
            entityId: en.studentId,
            oldValue: { status: statusOf.get(en.studentId) ?? null },
            newValue: { status: "passed_out", reason: "Course completed" },
          },
          tx,
        );
        counts.completed += 1;
        changes.push({
          enrollmentId: en.enrollmentId,
          student: names.get(en.studentId) ?? "",
          decision,
          newEnrollmentId: null,
          ...overridden(en.enrollmentId),
        });
        continue;
      }
      if (!toAy || alreadyEnrolled.has(en.studentId)) {
        counts.skipped += 1;
        continue;
      }

      // Roll numbers are unique within a batch, so the number moves to the new enrollment.
      await tx
        .update(enrollment)
        .set({ ...status(decision === "promote" ? "promoted" : "detained"), rollNo: null })
        .where(eq(enrollment.enrollmentId, en.enrollmentId));
      const [res] = await tx.insert(enrollment).values({
        studentId: en.studentId,
        batchId,
        ayId: toAy.ayId,
        sectionId,
        yearNo: decision === "promote" ? en.yearNo + 1 : en.yearNo,
        semesterNo: 1,
        rollNo: en.rollNo,
        isHosteller: en.isHosteller,
        ...status("active"),
        createdBy: actorUserId,
      });
      const newEnrollmentId = Number(res.insertId);
      await createLeaveBalances(newEnrollmentId, { actorUserId }, tx);
      await tryAutoAssignDefaultFeePlanForEnrollment({ enrollmentId: newEnrollmentId, actorUserId }, tx);

      if (decision === "promote") counts.promoted += 1;
      else counts.detained += 1;
      changes.push({
        enrollmentId: en.enrollmentId,
        student: names.get(en.studentId) ?? "",
        decision,
        newEnrollmentId,
        ...(decision === "promote" ? overridden(en.enrollmentId) : {}),
      });
    }

    const after = await countBySection();
    for (const s of sections) {
      const size = { capacity: s.capacity, before: before.get(s.sectionId) ?? 0, after: after.get(s.sectionId) ?? 0 };
      if (sectionOverfilled(size)) {
        throw new PromotionError(`Section ${s.name} holds ${s.capacity} students; this would make it ${size.after}.`);
      }
    }

    if (changes.length > 0) {
      await recordAudit(
        {
          userId: actorUserId,
          action: "enrollment.promote",
          entityName: "enrollment",
          entityId: `${batchId}:${fromAyId}->${toAy?.ayId ?? "none"}`,
          newValue: { batchId, fromAyId, toAyId: toAy?.ayId ?? null, ...counts, changes },
        },
        tx,
      );
    }
    return counts;
  });
}

/** Dropping or passing out a student closes their current year; bringing them back reopens it. */
export async function syncEnrollmentToStatus(
  p: { studentId: number; from: string; to: string; actorUserId: number },
  tx: Tx,
): Promise<void> {
  const change = enrollmentChangeFor(p.from, p.to);
  if (!change) return;
  const rows = await tx
    .select({ enrollmentId: enrollment.enrollmentId, status: enrollment.status })
    .from(enrollment)
    .where(
      and(
        eq(enrollment.studentId, p.studentId),
        inArray(enrollment.status, ["active", "dropped", "passed_out"]),
      ),
    )
    .orderBy(desc(enrollment.enrollmentId))
    .for("update");
  const active = rows.filter((x) => x.status === "active");
  const targets = change === "reopen" ? (active.length > 0 ? [] : rows.slice(0, 1)) : active;
  const next = change === "reopen" ? "active" : change.close;
  const statusId = (await getMaster("enrollment_status")).find((s) => s.code === next)?.valueId ?? null;
  for (const t of targets) {
    await tx.update(enrollment).set({ status: next, statusId }).where(eq(enrollment.enrollmentId, t.enrollmentId));
    await recordAudit(
      {
        userId: p.actorUserId,
        action: "enrollment.status_update",
        entityName: "enrollment",
        entityId: t.enrollmentId,
        oldValue: { status: t.status },
        newValue: { status: next, reason: `Student status set to ${p.to}` },
      },
      tx,
    );
  }
}
