/** What a board or university adds to an exam: a roll number for each student, its result date, and totals with internal marks (change 71). */
import { and, eq, inArray, isNotNull } from "drizzle-orm";

import { db, type Tx } from "@/db";
import { assessmentComponent, examBoard, examPaperInternal, examRoll } from "@/db/schema";
import { orNone } from "@/lib/days-off";

type Runner = Tx | typeof db;

/** Exam roll numbers by enrollment; without `enrollmentIds` of everybody. */
export async function examRolls(examId: number, runner: Runner = db, enrollmentIds?: readonly number[]): Promise<Map<number, string>> {
  if (enrollmentIds?.length === 0) return new Map();
  const rows = await orNone(
    runner
      .select({ enrollmentId: examRoll.enrollmentId, rollNo: examRoll.rollNo })
      .from(examRoll)
      .where(and(eq(examRoll.examId, examId), isNotNull(examRoll.rollNo), enrollmentIds ? inArray(examRoll.enrollmentId, [...enrollmentIds]) : undefined)),
  );
  return new Map(rows.map((r) => [r.enrollmentId, r.rollNo!]));
}

/** The day the board gave out the result, when it was entered. */
export async function boardResultDate(examId: number, runner: Runner = db): Promise<string | null> {
  const [row] = await orNone(runner.select({ on: examBoard.resultDate }).from(examBoard).where(eq(examBoard.examId, examId)).limit(1));
  return row?.on ?? null;
}

export type InternalPart = { componentId: number; max: number };

/** Papers whose marks are the total with an internal part, and that part. */
export async function internalPartsOfPapers(runner: Runner, scheduleIds: readonly number[]): Promise<Map<number, InternalPart>> {
  if (scheduleIds.length === 0) return new Map();
  const rows = await orNone(
    runner
      .select({ scheduleId: examPaperInternal.scheduleId, componentId: assessmentComponent.componentId, max: assessmentComponent.maxMarks })
      .from(examPaperInternal)
      .innerJoin(assessmentComponent, eq(examPaperInternal.componentId, assessmentComponent.componentId))
      .where(inArray(examPaperInternal.scheduleId, [...scheduleIds])),
  );
  return new Map(rows.map(({ scheduleId, ...part }) => [scheduleId, part]));
}
