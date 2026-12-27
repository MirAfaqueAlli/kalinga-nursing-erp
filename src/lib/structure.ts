import { and, asc, count, desc, eq, inArray } from "drizzle-orm";

import { db } from "@/db";
import {
  academicYear,
  batch,
  department,
  enrollment,
  institution,
  programme,
  section,
  staff,
  userAccount,
} from "@/db/schema";
export { datesOverlap } from "@/lib/date-utils";

export async function getCurrentAcademicYear(institutionId?: number) {
  const cond = institutionId
    ? and(eq(academicYear.isCurrent, 1), eq(academicYear.institutionId, institutionId))
    : eq(academicYear.isCurrent, 1);

  const rows = await db.select().from(academicYear).where(cond).limit(1);
  return rows[0] ?? null;
}

export async function getBatchesForProgramme(
  programmeId: number,
  options?: { includeInactive?: boolean },
) {
  const cond = options?.includeInactive
    ? eq(batch.programmeId, programmeId)
    : and(eq(batch.programmeId, programmeId), eq(batch.isActive, 1));

  return db
    .select()
    .from(batch)
    .where(cond)
    .orderBy(desc(batch.startYear), asc(batch.name));
}

export async function getSections(
  batchId: number,
  options?: { includeInactive?: boolean },
) {
  const cond = options?.includeInactive
    ? eq(section.batchId, batchId)
    : and(eq(section.batchId, batchId), eq(section.isActive, 1));

  return db.select().from(section).where(cond).orderBy(asc(section.name));
}

export async function getCollegeStructureTree() {
  const [institutions, depts, progs, batches, sections, years] = await Promise.all([
    db.select().from(institution).orderBy(asc(institution.institutionId)),
    db
      .select({
        deptId: department.deptId,
        institutionId: department.institutionId,
        name: department.name,
        headUserId: department.headUserId,
        headName: userAccount.username,
        isActive: department.isActive,
      })
      .from(department)
      .leftJoin(userAccount, eq(department.headUserId, userAccount.userId))
      .orderBy(asc(department.name)),
    db.select().from(programme).orderBy(asc(programme.name)),
    db
      .select({
        batchId: batch.batchId,
        programmeId: batch.programmeId,
        name: batch.name,
        startYear: batch.startYear,
        endYear: batch.endYear,
        coordinatorStaffId: batch.coordinatorStaffId,
        coordinatorName: staff.name,
        isActive: batch.isActive,
      })
      .from(batch)
      .leftJoin(staff, eq(batch.coordinatorStaffId, staff.staffId))
      .orderBy(desc(batch.startYear), asc(batch.name)),
    db.select().from(section).orderBy(asc(section.name)),
    db.select().from(academicYear).orderBy(desc(academicYear.isCurrent), desc(academicYear.label)),
  ]);

  const current = years.find((y) => y.isCurrent === 1) ?? null;
  const headIds = depts.map((d) => d.headUserId).filter((id): id is number => id != null);

  const [headStaff, staffCounts, enrolled] = await Promise.all([
    headIds.length
      ? db
          .select({ userId: staff.userId, name: staff.name })
          .from(staff)
          .where(inArray(staff.userId, headIds))
      : [],
    db
      .select({ deptId: staff.deptId, n: count() })
      .from(staff)
      .where(eq(staff.status, "active"))
      .groupBy(staff.deptId),
    current
      ? db
          .select({
            batchId: enrollment.batchId,
            sectionId: enrollment.sectionId,
            yearNo: enrollment.yearNo,
            n: count(),
          })
          .from(enrollment)
          .where(and(eq(enrollment.ayId, current.ayId), eq(enrollment.status, "active")))
          .groupBy(enrollment.batchId, enrollment.sectionId, enrollment.yearNo)
      : [],
  ]);

  const headStaffName = new Map(headStaff.map((s) => [s.userId, s.name]));
  const staffByDept = new Map(staffCounts.map((r) => [r.deptId, Number(r.n)]));

  return {
    institutions,
    departments: depts.map((d) => ({
      ...d,
      /** The head's name from their staff record, or null if their login has none. */
      headStaffName: d.headUserId != null ? (headStaffName.get(d.headUserId) ?? null) : null,
      activeStaff: staffByDept.get(d.deptId) ?? 0,
    })),
    programmes: progs,
    batches,
    sections,
    academicYears: years,
    /** Active enrollments in the current academic year, by batch, section and year of study. */
    currentEnrollments: enrolled.map((e) => ({
      batchId: e.batchId,
      sectionId: e.sectionId,
      yearNo: Number(e.yearNo),
      count: Number(e.n),
    })),
  };
}
