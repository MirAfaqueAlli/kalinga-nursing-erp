/** The units of the syllabus. Also readable while migration 65 (parts, topics, practical hours) has not been run. */
import { and, asc, eq, inArray, type SQL } from "drizzle-orm";

import { db, type Tx } from "@/db";
import { syllabusUnit } from "@/db/schema";
import { isPendingMigration } from "@/lib/db-errors";

type Exec = typeof db | Tx;

/** Shown when something needs migration 65. */
export const PLANS_PENDING = "Lesson plans need database change 65, which has not been run yet.";

export type Unit = {
  unitId: number;
  courseId: number;
  /** "Anatomy": subjects of several parts number the units of each part by itself. */
  part: string | null;
  sortOrder: number;
  unitNo: number;
  title: string;
  hours: number;
  /** Of `hours`. */
  practicalHours: number;
  learningOutcome: string | null;
  /** What the syllabus prints under the unit, one topic per line. */
  content: string | null;
  /** Prepared for the college and not confirmed yet. */
  needsCheck: boolean;
  isActive: boolean;
};

const before65 = {
  unitId: syllabusUnit.unitId,
  courseId: syllabusUnit.courseId,
  unitNo: syllabusUnit.unitNo,
  title: syllabusUnit.title,
  hours: syllabusUnit.hours,
  learningOutcome: syllabusUnit.learningOutcome,
  isActive: syllabusUnit.isActive,
};

/** In the order of the syllabus; `ready` is false while migration 65 has not been run. */
export async function listSyllabusUnits(
  courseIds: readonly number[],
  options: { includeInactive?: boolean } = {},
  q: Exec = db,
): Promise<{ units: Unit[]; ready: boolean }> {
  const where: SQL | undefined = and(
    inArray(syllabusUnit.courseId, courseIds.length > 0 ? [...new Set(courseIds)] : [0]),
    options.includeInactive ? undefined : eq(syllabusUnit.isActive, 1),
  );
  try {
    const rows = await q
      .select({
        ...before65,
        part: syllabusUnit.part,
        sortOrder: syllabusUnit.sortOrder,
        practicalHours: syllabusUnit.practicalHours,
        content: syllabusUnit.content,
        needsCheck: syllabusUnit.needsCheck,
      })
      .from(syllabusUnit)
      .where(where)
      .orderBy(asc(syllabusUnit.sortOrder), asc(syllabusUnit.unitNo), asc(syllabusUnit.unitId));
    return { units: rows.map((x) => ({ ...x, needsCheck: x.needsCheck === 1, isActive: x.isActive === 1 })), ready: true };
  } catch (e) {
    if (!isPendingMigration(e)) throw e;
    const rows = await q
      .select(before65)
      .from(syllabusUnit)
      .where(where)
      .orderBy(asc(syllabusUnit.unitNo), asc(syllabusUnit.unitId));
    return {
      units: rows.map((x) => ({
        ...x,
        part: null,
        sortOrder: 0,
        practicalHours: 0,
        content: null,
        needsCheck: false,
        isActive: x.isActive === 1,
      })),
      ready: false,
    };
  }
}

/** The number and title of single units, switched off or not. */
export async function unitNames(
  unitIds: readonly number[],
  q: Exec = db,
): Promise<Map<number, { unitId: number; part: string | null; unitNo: number; title: string }>> {
  if (unitIds.length === 0) return new Map();
  const names = { unitId: syllabusUnit.unitId, unitNo: syllabusUnit.unitNo, title: syllabusUnit.title };
  const where = inArray(syllabusUnit.unitId, [...new Set(unitIds)]);
  try {
    const rows = await q.select({ ...names, part: syllabusUnit.part }).from(syllabusUnit).where(where);
    return new Map(rows.map((x) => [x.unitId, x]));
  } catch (e) {
    if (!isPendingMigration(e)) throw e;
    const rows = await q.select(names).from(syllabusUnit).where(where);
    return new Map(rows.map((x) => [x.unitId, { ...x, part: null }]));
  }
}
