/** Where every batch stands now: running, course over, passed out or switched off. */
import { and, countDistinct, eq, inArray } from "drizzle-orm";
import { cache } from "react";

import { db, type Tx } from "@/db";
import { academicYear, batch, enrollment, programme } from "@/db/schema";
import { batchState, isOpenBatch, type BatchState } from "@/lib/batch-rules";
import { todayKolkataIso } from "@/lib/leave-rules";

export type BatchNow = {
  programmeId: number;
  state: BatchState;
  /** Students still studying in it. */
  students: number;
  /** Students who completed the course. */
  completed: number;
};

/** All batches, or only one of them. */
export async function readBatchStates(exec: typeof db | Tx = db, batchId?: number): Promise<Map<number, BatchNow>> {
  const [rows, counts, [year]] = await Promise.all([
    exec
      .select({
        batchId: batch.batchId,
        programmeId: batch.programmeId,
        startYear: batch.startYear,
        isActive: batch.isActive,
        durationYears: programme.durationYears,
      })
      .from(batch)
      .innerJoin(programme, eq(batch.programmeId, programme.programmeId))
      .where(batchId ? eq(batch.batchId, batchId) : undefined),
    exec
      .select({ batchId: enrollment.batchId, status: enrollment.status, n: countDistinct(enrollment.studentId) })
      .from(enrollment)
      .where(
        and(
          inArray(enrollment.status, ["active", "passed_out"]),
          batchId ? eq(enrollment.batchId, batchId) : undefined,
        ),
      )
      .groupBy(enrollment.batchId, enrollment.status),
    exec
      .select({ startDate: academicYear.startDate, endDate: academicYear.endDate })
      .from(academicYear)
      .where(eq(academicYear.isCurrent, 1))
      .limit(1),
  ]);
  const today = todayKolkataIso();
  const of = (id: number, status: string) =>
    Number(counts.find((c) => c.batchId === id && c.status === status)?.n ?? 0);
  return new Map(
    rows.map((b) => {
      const students = of(b.batchId, "active");
      const state = batchState({
        isActive: b.isActive === 1,
        startYear: Number(b.startYear),
        durationYears: b.durationYears,
        students,
        year: year ?? null,
        today,
      });
      return [b.batchId, { programmeId: b.programmeId, state, students, completed: of(b.batchId, "passed_out") }];
    }),
  );
}

/** The same for pages, read once however many lists ask for it. */
export const getBatchStates = cache(() => readBatchStates());

/** Marks the passed-out ones, for lists that offer them apart. */
export async function markPassedOut<T extends { batchId: number }>(rows: readonly T[]): Promise<Array<T & { passedOut: boolean }>> {
  const states = await getBatchStates();
  return rows.map((b) => ({ ...b, passedOut: states.get(b.batchId)?.state === "passed_out" }));
}

/** Only batches that still have students to do something for, or will have. */
export async function onlyOpen<T extends { batchId: number }>(rows: readonly T[]): Promise<T[]> {
  const states = await getBatchStates();
  return rows.filter((b) => isOpenBatch(states.get(b.batchId)?.state));
}

/**
 * Whose records a report reads: current students, or for a passed-out batch
 * those who finished (of a chosen year: everyone who studied in it then).
 */
export async function reportStatuses(p: { batchId?: number | null; ayId?: number | null }): Promise<string[]> {
  const state = p.batchId ? (await getBatchStates()).get(p.batchId)?.state : undefined;
  if (state !== "passed_out") return ["active"];
  return p.ayId ? ["passed_out", "promoted", "detained"] : ["passed_out"];
}

/** Enrolments of students who studied in that year, whatever came after it. */
export const STUDIED = ["active", "promoted", "detained", "passed_out", "alumni"] as const;

/** Why no new work can be saved for this batch, or null. */
export async function closedBatchProblem(batchId: number, exec: typeof db | Tx = db): Promise<string | null> {
  const state = (await readBatchStates(exec, batchId)).get(batchId)?.state;
  if (!state) return "Batch not found.";
  if (state === "passed_out") return "This batch has passed out.";
  return state === "off" ? "This batch is switched off." : null;
}
