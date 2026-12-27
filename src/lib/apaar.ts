import { eq, inArray } from "drizzle-orm";

import { db, type Tx } from "@/db";
import { studentApaar } from "@/db/schema";
import { isPendingMigration } from "@/lib/db-errors";

/**
 * Students' APAAR IDs (migration 57). Until the migration is applied, reads
 * return nothing and `apaarReady` is false so pages can hide the field.
 */
export async function getApaarIds(studentIds: readonly number[]): Promise<{ ready: boolean; ids: Map<number, string> }> {
  const ids = [...new Set(studentIds)].filter((n) => Number.isInteger(n) && n > 0);
  try {
    const rows = ids.length
      ? await db
          .select({ studentId: studentApaar.studentId, apaarId: studentApaar.apaarId })
          .from(studentApaar)
          .where(inArray(studentApaar.studentId, ids))
      : await db.select({ studentId: studentApaar.studentId, apaarId: studentApaar.apaarId }).from(studentApaar).limit(0);
    return { ready: true, ids: new Map(rows.filter((r) => r.apaarId).map((r) => [r.studentId, r.apaarId as string])) };
  } catch (e) {
    if (isPendingMigration(e)) return { ready: false, ids: new Map() };
    throw e;
  }
}

export async function getApaarId(studentId: number): Promise<{ ready: boolean; apaarId: string | null }> {
  const { ready, ids } = await getApaarIds([studentId]);
  return { ready, apaarId: ids.get(studentId) ?? null };
}

/** The student who already holds this APAAR ID, if another one does. */
export async function apaarHolder(apaarId: string, exceptStudentId: number, tx: Tx | typeof db = db): Promise<number | null> {
  const [row] = await tx
    .select({ studentId: studentApaar.studentId })
    .from(studentApaar)
    .where(eq(studentApaar.apaarId, apaarId))
    .limit(1);
  return row && row.studentId !== exceptStudentId ? row.studentId : null;
}

/** Save (or clear, with null) a student's APAAR ID. */
export async function setApaarId(
  studentId: number,
  apaarId: string | null,
  userId: number,
  tx: Tx | typeof db = db,
): Promise<void> {
  await tx
    .insert(studentApaar)
    .values({ studentId, apaarId, updatedBy: userId })
    .onDuplicateKeyUpdate({ set: { apaarId, updatedBy: userId } });
}
