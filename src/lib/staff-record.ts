import { and, asc, count, countDistinct, eq, gte, isNull, or } from "drizzle-orm";

import { db } from "@/db";
import {
  academicYear,
  batch,
  bookIssue,
  clinicalPosting,
  course,
  courseOffering,
  curriculumCourse,
  libraryMember,
  offeringFaculty,
} from "@/db/schema";
import { onlyOpen } from "@/lib/batch-states";

/** Subjects a staff member teaches in one academic year. */
export function listStaffTeaching(staffId: number, ayId: number) {
  return db
    .select({
      offeringId: courseOffering.offeringId,
      code: course.code,
      title: course.title,
      yearNo: curriculumCourse.yearNo,
      batchName: batch.name,
      role: offeringFaculty.role,
    })
    .from(offeringFaculty)
    .innerJoin(courseOffering, eq(offeringFaculty.offeringId, courseOffering.offeringId))
    .innerJoin(curriculumCourse, eq(courseOffering.ccId, curriculumCourse.ccId))
    .innerJoin(course, eq(curriculumCourse.courseId, course.courseId))
    .innerJoin(batch, eq(courseOffering.batchId, batch.batchId))
    .where(
      and(
        eq(offeringFaculty.staffId, staffId),
        eq(offeringFaculty.isActive, 1),
        eq(courseOffering.isActive, 1),
        eq(courseOffering.ayId, ayId),
      ),
    )
    .orderBy(asc(batch.name), asc(curriculumCourse.yearNo), asc(course.code));
}

/** Batches whose coordinator is this staff member; for a passed-out one there is nothing left to coordinate. */
export async function listCoordinatedBatches(staffId: number) {
  const rows = await db
    .select({ batchId: batch.batchId, name: batch.name })
    .from(batch)
    .where(and(eq(batch.coordinatorStaffId, staffId), eq(batch.isActive, 1)))
    .orderBy(asc(batch.name));
  return onlyOpen(rows);
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** What a staff member still holds, in words, for handing over before they leave. */
export async function staffStillHas(p: { staffId: number; userId: number | null; today: string }): Promise<string[]> {
  const [[subjects], batches, [clinical], [books]] = await Promise.all([
    db
      .select({ n: count() })
      .from(offeringFaculty)
      .innerJoin(courseOffering, eq(offeringFaculty.offeringId, courseOffering.offeringId))
      .innerJoin(academicYear, eq(courseOffering.ayId, academicYear.ayId))
      .where(
        and(
          eq(offeringFaculty.staffId, p.staffId),
          eq(offeringFaculty.isActive, 1),
          eq(courseOffering.isActive, 1),
          gte(academicYear.endDate, p.today),
        ),
      ),
    listCoordinatedBatches(p.staffId),
    db
      .select({ n: countDistinct(clinicalPosting.enrollmentId) })
      .from(clinicalPosting)
      .where(
        and(
          eq(clinicalPosting.supervisorStaffId, p.staffId),
          eq(clinicalPosting.status, "active"),
          or(isNull(clinicalPosting.endDate), gte(clinicalPosting.endDate, p.today)),
        ),
      ),
    p.userId
      ? db
          .select({ n: count() })
          .from(bookIssue)
          .innerJoin(libraryMember, eq(bookIssue.memberId, libraryMember.memberId))
          .where(and(eq(libraryMember.userId, p.userId), eq(bookIssue.status, "issued")))
      : Promise.resolve([{ n: 0 }]),
  ]);
  const out: string[] = [];
  if (Number(subjects?.n)) out.push(plural(Number(subjects.n), "subject"));
  if (batches.length) out.push(`coordinator of ${batches.map((b) => b.name).join(" and ")}`);
  if (Number(clinical?.n)) out.push(`${plural(Number(clinical.n), "student")} on clinical postings`);
  if (Number(books?.n)) out.push(plural(Number(books.n), "library book"));
  return out;
}
