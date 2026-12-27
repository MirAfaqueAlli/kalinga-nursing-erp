import { and, asc, eq, inArray, sql } from "drizzle-orm";

import { db, withTransaction } from "@/db";
import { batch, enrollment, section, student } from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import { sectionOverfilled } from "@/lib/promotion-rules";

/** A refusal to show to the user; nothing was changed. */
export class SectionAssignError extends Error {}

export type BatchRosterRow = {
  enrollmentId: number;
  batchId: number;
  name: string;
  admissionNo: string;
  rollNo: string | null;
  yearNo: number;
  sectionId: number | null;
};

/** Active students of the given batches, for placing them in sections. */
export async function getBatchRosters(batchIds: number[]): Promise<Map<number, BatchRosterRow[]>> {
  const out = new Map<number, BatchRosterRow[]>();
  if (batchIds.length === 0) return out;
  const rows = await db
    .select({
      enrollmentId: enrollment.enrollmentId,
      batchId: enrollment.batchId,
      name: student.name,
      admissionNo: student.admissionNo,
      rollNo: enrollment.rollNo,
      yearNo: enrollment.yearNo,
      sectionId: enrollment.sectionId,
    })
    .from(enrollment)
    .innerJoin(student, eq(enrollment.studentId, student.studentId))
    .where(and(inArray(enrollment.batchId, batchIds), eq(enrollment.status, "active")))
    .orderBy(asc(enrollment.rollNo), asc(student.name));
  for (const r of rows) out.set(r.batchId, [...(out.get(r.batchId) ?? []), r]);
  return out;
}

export type SectionMove = {
  enrollmentId: number;
  /** The section shown on the screen when the form was opened. */
  fromSectionId: number | null;
  toSectionId: number | null;
};

/**
 * Puts active students of one batch into its sections, all or nothing. A row
 * that someone else changed since the form was opened is refused instead of
 * being overwritten. Sections may not go over their capacity.
 */
export async function setEnrollmentSections(params: {
  batchId: number;
  moves: readonly SectionMove[];
  actorUserId: number;
}): Promise<{ moved: number }> {
  const wanted = params.moves.filter((m) => m.fromSectionId !== m.toSectionId);
  if (wanted.length === 0) return { moved: 0 };

  return withTransaction(async (tx) => {
    const locked = await tx.select({ id: batch.batchId }).from(batch).where(eq(batch.batchId, params.batchId)).for("update");
    if (locked.length === 0) throw new SectionAssignError("Batch not found.");

    const sections = await tx.select().from(section).where(eq(section.batchId, params.batchId));
    const rows = await tx
      .select({ enrollmentId: enrollment.enrollmentId, sectionId: enrollment.sectionId, name: student.name })
      .from(enrollment)
      .innerJoin(student, eq(enrollment.studentId, student.studentId))
      .where(
        and(
          eq(enrollment.batchId, params.batchId),
          eq(enrollment.status, "active"),
          inArray(
            enrollment.enrollmentId,
            wanted.map((m) => m.enrollmentId),
          ),
        ),
      )
      .for("update");
    const byId = new Map(rows.map((r) => [r.enrollmentId, r]));

    for (const m of wanted) {
      const row = byId.get(m.enrollmentId);
      if (!row) throw new SectionAssignError("A student in the list is no longer active in this batch. Reload the page.");
      if (row.sectionId !== m.fromSectionId) {
        throw new SectionAssignError(`${row.name}'s section was changed by someone else meanwhile. Reload the page.`);
      }
      if (m.toSectionId !== null && !sections.some((s) => s.sectionId === m.toSectionId && s.isActive === 1)) {
        throw new SectionAssignError(`${row.name}: choose an active section of this batch.`);
      }
    }

    const countBySection = async () =>
      new Map(
        (
          await tx
            .select({ sectionId: enrollment.sectionId, n: sql<number>`COUNT(*)` })
            .from(enrollment)
            .where(and(eq(enrollment.batchId, params.batchId), eq(enrollment.status, "active")))
            .groupBy(enrollment.sectionId)
        ).map((r) => [r.sectionId, Number(r.n)]),
      );
    const before = await countBySection();
    for (const m of wanted) {
      await tx.update(enrollment).set({ sectionId: m.toSectionId }).where(eq(enrollment.enrollmentId, m.enrollmentId));
    }
    const after = await countBySection();
    for (const s of sections) {
      const size = { capacity: s.capacity, before: before.get(s.sectionId) ?? 0, after: after.get(s.sectionId) ?? 0 };
      if (sectionOverfilled(size)) {
        throw new SectionAssignError(`Section ${s.name} holds ${s.capacity} students; this would make it ${size.after}.`);
      }
    }

    await recordAudit(
      {
        userId: params.actorUserId,
        action: "enrollment.section_assign",
        entityName: "batch",
        entityId: params.batchId,
        oldValue: wanted.map((m) => ({ enrollmentId: m.enrollmentId, sectionId: m.fromSectionId })),
        newValue: wanted.map((m) => ({ enrollmentId: m.enrollmentId, sectionId: m.toSectionId })),
      },
      tx,
    );
    return { moved: wanted.length };
  });
}
