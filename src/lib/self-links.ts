import { and, eq } from "drizzle-orm";
import { cache } from "react";

import { db } from "@/db";
import { batch, clinicalPosting, designation, enrollment, internship, invigilationDuty, offeringFaculty, staff, student, substitution, trainingEnrollment, trainingProgram } from "@/db/schema";

import { isTeachingPost } from "./staff-directory-rules";
import { listProgramsForStudent } from "./training";

export type SelfLinks = {
  student: boolean;
  staff: boolean;
  /** A teaching or clinical post, or classes of their own: My Classes, About My Teaching. */
  teaches: boolean;
  /** Teaches, or was ever given an exam duty: My Invigilation. */
  duties: boolean;
  /** Coordinates a batch: its sections, student leave, promotions and docbooks. */
  coordinates: boolean;
  /** A student with a hospital posting: Clinical Training. */
  clinical: boolean;
  /** A student with a training or internship, or a training they can join: Training & Internship. */
  training: boolean;
};

/**
 * Whether a login belongs to a student and/or a staff member. The "My …"
 * pages (student.self.view / staff.self.view) are only offered to logins that
 * are linked: the Super Admin holds every permission but is neither. The
 * teaching ones are not offered to the Principal and the office unless they teach.
 */
export const getSelfLinks = cache(async (userId: number): Promise<SelfLinks> => {
  const [s, [me]] = await Promise.all([
    db.select({ id: student.studentId }).from(student).where(eq(student.userId, userId)).limit(1),
    db
      .select({ id: staff.staffId, group: designation.category })
      .from(staff)
      .leftJoin(designation, eq(staff.designationId, designation.designationId))
      .where(eq(staff.userId, userId))
      .limit(1),
  ]);
  const links = { student: s.length > 0, staff: Boolean(me), teaches: false, duties: false, coordinates: false, clinical: false, training: false };
  if (!me) return s.length > 0 ? { ...links, ...(await studentLinks(userId, s[0].id)) } : links;
  const [own] = await db
    .select({ id: batch.batchId })
    .from(batch)
    .where(and(eq(batch.coordinatorStaffId, me.id), eq(batch.isActive, 1)))
    .limit(1);
  links.coordinates = own !== undefined;
  if (isTeachingPost(me.group)) return { ...links, teaches: true, duties: true };
  const [subjects, covers, duties] = await Promise.all([
    db
      .select({ id: offeringFaculty.offeringId })
      .from(offeringFaculty)
      .where(and(eq(offeringFaculty.staffId, me.id), eq(offeringFaculty.isActive, 1)))
      .limit(1),
    db.select({ id: substitution.subId }).from(substitution).where(eq(substitution.substituteStaffId, me.id)).limit(1),
    db
      .select({ id: invigilationDuty.scheduleId })
      .from(invigilationDuty)
      .where(and(eq(invigilationDuty.staffId, me.id), eq(invigilationDuty.isActive, 1)))
      .limit(1),
  ]);
  const teaches = subjects.length > 0 || covers.length > 0;
  return { ...links, teaches, duties: teaches || duties.length > 0 };
});

/** What a student has had so far; the menu leaves out the rest until then. */
async function studentLinks(userId: number, studentId: number): Promise<Pick<SelfLinks, "clinical" | "training">> {
  const [postings, internships, trainings, open] = await Promise.all([
    db
      .select({ id: clinicalPosting.postingId })
      .from(clinicalPosting)
      .innerJoin(enrollment, eq(enrollment.enrollmentId, clinicalPosting.enrollmentId))
      .where(eq(enrollment.studentId, studentId))
      .limit(1),
    db
      .select({ id: internship.internshipId })
      .from(internship)
      .innerJoin(enrollment, eq(enrollment.enrollmentId, internship.enrollmentId))
      .where(eq(enrollment.studentId, studentId))
      .limit(1),
    db.select({ id: trainingEnrollment.id }).from(trainingEnrollment).where(eq(trainingEnrollment.studentId, studentId)).limit(1),
    db.select({ id: trainingProgram.programId }).from(trainingProgram).where(eq(trainingProgram.status, "open")).limit(1),
  ]);
  const has = internships.length > 0 || trainings.length > 0;
  return { clinical: postings.length > 0, training: has || (open.length > 0 && (await listProgramsForStudent(userId)).open.length > 0) };
}
