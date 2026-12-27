/**
 * What a punishment does elsewhere: a suspension shows on the attendance page, an
 * exam ban holds the hall ticket back. Both follow the student, not the year.
 */
import { and, eq, gte, inArray, isNotNull, lte, ne } from "drizzle-orm";
import { alias } from "drizzle-orm/mysql-core";

import { db } from "@/db";
import { disciplinaryAction, disciplineCase, enrollment } from "@/db/schema";
import { orNone } from "@/lib/days-off";

/** Of these students, who is suspended on this day. */
export async function suspendedOn(enrollmentIds: readonly number[], date: string): Promise<Map<number, { from: string; to: string }>> {
  const out = new Map<number, { from: string; to: string }>();
  if (enrollmentIds.length === 0) return out;
  const at = alias(enrollment, "at");
  const rows = await db
    .select({ enrollmentId: at.enrollmentId, from: disciplinaryAction.suspensionFrom, to: disciplinaryAction.suspensionTo })
    .from(disciplinaryAction)
    .innerJoin(enrollment, eq(disciplinaryAction.enrollmentId, enrollment.enrollmentId))
    .innerJoin(at, eq(at.studentId, enrollment.studentId))
    .where(and(inArray(at.enrollmentId, [...enrollmentIds]), ne(disciplinaryAction.status, "withdrawn"), lte(disciplinaryAction.suspensionFrom, date), gte(disciplinaryAction.suspensionTo, date)));
  for (const r of rows) {
    // Two at once: the one that ends last.
    if (r.from && r.to && r.to > (out.get(r.enrollmentId)?.to ?? "")) out.set(r.enrollmentId, { from: r.from, to: r.to });
  }
  return out;
}

export type ExamBan = { caseNo: string; from: string; to: string | null };

/** The exam bans that stand, of these students. None before migration 83. */
export async function examBansOf(enrollmentIds: readonly number[]): Promise<Map<number, ExamBan[]>> {
  const out = new Map<number, ExamBan[]>();
  if (enrollmentIds.length === 0) return out;
  const at = alias(enrollment, "at");
  const rows = await orNone(
    db
      .select({ enrollmentId: at.enrollmentId, caseNo: disciplineCase.caseNo, from: disciplineCase.banFrom, to: disciplineCase.banTo })
      .from(disciplineCase)
      .innerJoin(enrollment, eq(disciplineCase.enrollmentId, enrollment.enrollmentId))
      .innerJoin(at, eq(at.studentId, enrollment.studentId))
      .where(and(inArray(at.enrollmentId, [...enrollmentIds]), inArray(disciplineCase.status, ["decided", "closed"]), isNotNull(disciplineCase.banFrom))),
  );
  for (const r of rows) out.set(r.enrollmentId, [...(out.get(r.enrollmentId) ?? []), { caseNo: r.caseNo, from: r.from!, to: r.to }]);
  return out;
}
