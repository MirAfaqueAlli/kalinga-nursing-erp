import { and, desc, eq, inArray, sql } from "drizzle-orm";

import { db } from "@/db";
import { courseOffering, enrollment, staff, timetableSlot } from "@/db/schema";
import type { SessionUser } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { listCoordinatedBatchIds } from "@/lib/batch-coordination";
import { isTeacherView, levelInBatch, STUDENT_CONTACT, STUDENT_TAUGHT, STUDENT_VIEW, type StudentAccess, type StudentLevel } from "@/lib/student-access-rules";
import { listTaughtOfferingIds } from "@/lib/teaching-access";

export * from "@/lib/student-access-rules";

type Actor = Pick<SessionUser, "userId" | "isSuper" | "permissions">;

/** Batches with a subject or a weekly class of this teacher. */
async function listTaughtBatchIds(staffId: number): Promise<number[]> {
  const offeringIds = await listTaughtOfferingIds(staffId);
  const [subjects, slots] = await Promise.all([
    offeringIds.length > 0
      ? db.selectDistinct({ batchId: courseOffering.batchId }).from(courseOffering).where(inArray(courseOffering.offeringId, offeringIds))
      : [],
    db
      .selectDistinct({ batchId: courseOffering.batchId })
      .from(timetableSlot)
      .innerJoin(courseOffering, eq(timetableSlot.offeringId, courseOffering.offeringId))
      .where(and(eq(timetableSlot.staffId, staffId), eq(timetableSlot.isActive, 1))),
  ]);
  return [...new Set([...subjects, ...slots].map((x) => x.batchId))];
}

export async function getStudentAccess(user: Actor): Promise<StudentAccess> {
  const none = new Set<number>();
  if (hasPermission(user, STUDENT_VIEW)) return { all: true, full: none, card: none };
  const contact = hasPermission(user, STUDENT_CONTACT);
  if (!hasPermission(user, STUDENT_TAUGHT)) return { all: false, full: none, card: none, contact };
  const [me] = await db.select({ staffId: staff.staffId }).from(staff).where(eq(staff.userId, user.userId)).limit(1);
  if (!me) return { all: false, full: none, card: none, contact };
  const [full, card] = await Promise.all([listCoordinatedBatchIds(me.staffId), listTaughtBatchIds(me.staffId)]);
  return { all: false, full: new Set(full), card: new Set(card), contact };
}

/** The batch a student is in: of the active year, else the latest one. */
export async function batchOfStudent(studentId: number): Promise<number | null> {
  const [row] = await db
    .select({ batchId: enrollment.batchId })
    .from(enrollment)
    .where(eq(enrollment.studentId, studentId))
    .orderBy(desc(sql`${enrollment.status} = 'active'`), desc(enrollment.yearNo), desc(enrollment.enrollmentId))
    .limit(1);
  return row?.batchId ?? null;
}

export async function getStudentLevel(user: Actor, studentId: number): Promise<StudentLevel> {
  const access = await getStudentAccess(user);
  return access.all ? "full" : levelInBatch(access, await batchOfStudent(studentId));
}

/** A teacher opens the exams of the batches they teach; who has other exam work opens any. */
export async function mayOpenExam(user: Actor, exam: { batchId: number }): Promise<boolean> {
  return !isTeacherView(user) || levelInBatch(await getStudentAccess(user), exam.batchId) !== null;
}
