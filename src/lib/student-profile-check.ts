/**
 * Loads a student's first-login profile check (students chunk: reads `student`,
 * `guardian`, `student_document`). Required documents come from the admissions
 * setting `admissions.required_documents_by_programme`.
 */

import { and, desc, eq } from "drizzle-orm";

import { db } from "@/db";
import { batch, enrollment, guardian, masterValue, student, studentDocument } from "@/db/schema";
import { getRequiredDocs } from "@/lib/admissions";
import { refusedReason } from "@/lib/contact-change-rules";
import { getMaster } from "@/lib/masters";
import { buildProfileCheck, type ProfileCheck } from "@/lib/profile-check-rules";

export type StudentProfileCheck = {
  studentId: number;
  name: string;
  photoUrl: string | null;
  check: ProfileCheck;
  /** Kinds of document: valueId → code. */
  codeOf: Record<number, string>;
};

/** Null when the login is not linked to a student record. */
export async function getProfileCheckForUser(userId: number): Promise<StudentProfileCheck | null> {
  const rows = await db
    .select({ studentId: student.studentId, name: student.name, photoUrl: student.photoUrl })
    .from(student)
    .where(eq(student.userId, userId))
    .limit(1);
  const s = rows[0];
  if (!s) return null;

  const [enr, guardians, docs, docTypes] = await Promise.all([
    db
      .select({ programmeId: batch.programmeId })
      .from(enrollment)
      .innerJoin(batch, eq(batch.batchId, enrollment.batchId))
      .where(and(eq(enrollment.studentId, s.studentId), eq(enrollment.status, "active")))
      .orderBy(desc(enrollment.yearNo), desc(enrollment.enrollmentId))
      .limit(1),
    db
      .select({ name: guardian.name, phone: guardian.phone })
      .from(guardian)
      .where(and(eq(guardian.studentId, s.studentId), eq(guardian.isActive, 1))),
    db
      .select({ code: masterValue.code, verified: studentDocument.verified, isActive: studentDocument.isActive, remarks: studentDocument.remarks })
      .from(studentDocument)
      .leftJoin(masterValue, eq(masterValue.valueId, studentDocument.docTypeId))
      .where(eq(studentDocument.studentId, s.studentId))
      .orderBy(studentDocument.docId),
    getMaster("document_type", { includeInactive: true }),
  ]);
  // Without an active enrollment the "default" requirements apply.
  const requirements = await getRequiredDocs(enr[0]?.programmeId ?? 0);

  return {
    studentId: s.studentId,
    name: s.name,
    photoUrl: s.photoUrl,
    check: buildProfileCheck({
      hasPhoto: !!s.photoUrl,
      guardians,
      requirements,
      docs: docs.filter((d) => d.isActive === 1).map((d) => ({ code: d.code, verified: d.verified === 1 })),
      refused: Object.fromEntries(docs.flatMap((d) => (d.isActive === 0 && d.code && refusedReason(d.remarks) ? [[d.code, refusedReason(d.remarks)!]] : []))),
      docLabels: Object.fromEntries(docTypes.map((t) => [t.code, t.label])),
    }),
    codeOf: Object.fromEntries(docTypes.map((t) => [t.valueId, t.code])),
  };
}

/** True when a just-signed-in student still has something to do or to wait for. */
export async function shouldShowProfileCheck(userId: number): Promise<boolean> {
  const pc = await getProfileCheckForUser(userId);
  return !!pc && !pc.check.complete;
}
