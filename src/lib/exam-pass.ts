/** Pass marks by category: a category can have a lower percentage than the paper itself (Masters, Category). */
import { and, eq, inArray, isNotNull } from "drizzle-orm";

import { db, type Tx } from "@/db";
import { enrollment, exam, examPassMark, masterValue, student } from "@/db/schema";
import { orNone } from "@/lib/days-off";
import { categoryPassPercent, type CategoryPass } from "@/lib/exam-rules";
import { getMaster } from "@/lib/masters";

type Runner = Tx | typeof db;

/** The categories with pass marks of their own, as the lists stand now. */
export async function categoryPassList(): Promise<CategoryPass[]> {
  return (await getMaster("category")).flatMap((v) => {
    const pct = categoryPassPercent(v.extra);
    return pct === null ? [] : [{ label: v.label, pct }];
  });
}

/** The percentage of each student's category now; null where the paper's own pass marks count. */
export async function passPercents(runner: Runner, enrollmentIds: readonly number[]): Promise<Map<number, number | null>> {
  if (enrollmentIds.length === 0) return new Map();
  const rows = await runner
    .select({ enrollmentId: enrollment.enrollmentId, extra: masterValue.extra })
    .from(enrollment)
    .innerJoin(student, eq(enrollment.studentId, student.studentId))
    .leftJoin(masterValue, eq(student.categoryId, masterValue.valueId))
    .where(inArray(enrollment.enrollmentId, [...new Set(enrollmentIds)]));
  return new Map(rows.map((r) => [r.enrollmentId, categoryPassPercent(r.extra)]));
}

export type PassPercentOf = (examId: number, enrollmentId: number) => number | null;

/**
 * The percentage that counts for a student in an exam. A published result keeps the one it was
 * published with, so a later change of the rule or of a student's category doesn't change it.
 */
export async function passPercentOf(runner: Runner, examIds: readonly number[], enrollmentIds: readonly number[]): Promise<PassPercentOf> {
  if (examIds.length === 0 || enrollmentIds.length === 0) return () => null;
  const [now, kept] = await Promise.all([
    passPercents(runner, enrollmentIds),
    orNone(
      runner
        .select({ examId: examPassMark.examId, enrollmentId: examPassMark.enrollmentId, pct: examPassMark.passPct })
        .from(examPassMark)
        .innerJoin(exam, eq(examPassMark.examId, exam.examId))
        .where(
          and(
            inArray(examPassMark.examId, [...new Set(examIds)]),
            inArray(examPassMark.enrollmentId, [...new Set(enrollmentIds)]),
            eq(exam.status, "published"),
            isNotNull(exam.publishedOn),
          ),
        ),
    ),
  ]);
  const byResult = new Map(kept.map((k) => [`${k.examId}:${k.enrollmentId}`, k.pct === null ? null : Number(k.pct)]));
  return (examId, enrollmentId) => {
    const own = byResult.get(`${examId}:${enrollmentId}`);
    return own === undefined ? (now.get(enrollmentId) ?? null) : own;
  };
}
