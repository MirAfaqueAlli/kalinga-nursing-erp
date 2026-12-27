/** Study materials: files and links of a subject of a batch, by unit of the syllabus. Rules: `material-rules.ts`. */
import { and, asc, desc, eq, inArray, ne } from "drizzle-orm";

import { db, type Tx } from "@/db";
import {
  academicYear,
  batch,
  course,
  courseOffering,
  curriculumCourse,
  enrollment,
  lessonPlan,
  staff,
  student,
  studyMaterial,
  userAccount,
} from "@/db/schema";
import type { SessionUser } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { nowIndia } from "@/lib/class-cover";
import { isPendingMigration } from "@/lib/db-errors";
import type { PlanSubject } from "@/lib/lesson-plans";
import { kindOf, type MaterialKind } from "@/lib/material-rules";
import { canManageOfferingTeaching } from "@/lib/teaching-access";

type Exec = typeof db | Tx;

export const MATERIALS_PATH = "/academics/materials";
export const materialsPath = (offeringId: number) => `${MATERIALS_PATH}/${offeringId}`;
export const MY_MATERIALS_PATH = "/academics/my-materials";
/** Shown when something needs migration 67. */
export const MATERIALS_PENDING = "Study materials need database change 67, which has not been run yet.";

export type Material = {
  materialId: number;
  offeringId: number;
  /** Null: for the whole subject. */
  unitId: number | null;
  title: string;
  note: string | null;
  kind: MaterialKind;
  fileUrl: string | null;
  linkUrl: string | null;
  fileName: string | null;
  fileSize: number | null;
  addedBy: string | null;
  addedOn: string;
  isActive: boolean;
};

const before67 = {
  materialId: studyMaterial.materialId,
  offeringId: studyMaterial.offeringId,
  title: studyMaterial.title,
  note: studyMaterial.description,
  fileUrl: studyMaterial.fileUrl,
  staffName: staff.name,
  userName: userAccount.username,
  addedOn: studyMaterial.createdAt,
  isActive: studyMaterial.isActive,
};

/** The latest first; `ready` is false while migration 67 has not been run. */
export async function listMaterials(
  offeringIds: readonly number[],
  options: { includeInactive?: boolean } = {},
  q: Exec = db,
): Promise<{ materials: Material[]; ready: boolean }> {
  const where = and(
    inArray(studyMaterial.offeringId, offeringIds.length > 0 ? [...new Set(offeringIds)] : [0]),
    options.includeInactive ? undefined : eq(studyMaterial.isActive, 1),
  );
  const read = <T extends object>(more: T) => ({ ...before67, ...more });
  // The newest upload first, and what was added together in the order it was given.
  const order = [desc(studyMaterial.createdAt), asc(studyMaterial.materialId)] as const;
  const toMaterial = ({
    staffName,
    userName,
    ...x
  }: Omit<Material, "kind" | "addedBy" | "isActive"> & { staffName: string | null; userName: string | null; isActive: number }): Material => ({
    ...x,
    kind: kindOf(x),
    addedBy: staffName ?? userName,
    isActive: x.isActive === 1,
  });
  try {
    const rows = await q
      .select(
        read({
          unitId: studyMaterial.unitId,
          linkUrl: studyMaterial.linkUrl,
          fileName: studyMaterial.fileName,
          fileSize: studyMaterial.fileSize,
        }),
      )
      .from(studyMaterial)
      .leftJoin(staff, eq(studyMaterial.uploadedBy, staff.staffId))
      .leftJoin(userAccount, eq(studyMaterial.createdBy, userAccount.userId))
      .where(where)
      .orderBy(...order);
    return { materials: rows.map(toMaterial), ready: true };
  } catch (e) {
    if (!isPendingMigration(e)) throw e;
    const rows = await q
      .select(before67)
      .from(studyMaterial)
      .leftJoin(staff, eq(studyMaterial.uploadedBy, staff.staffId))
      .leftJoin(userAccount, eq(studyMaterial.createdBy, userAccount.userId))
      .where(where)
      .orderBy(...order);
    return { materials: rows.map((x) => toMaterial({ ...x, unitId: null, linkUrl: null, fileName: null, fileSize: null })), ready: false };
  }
}

/** Whether someone may add and change the materials of a subject: its teachers, and who manages all teaching. */
export async function mayChangeMaterials(
  session: SessionUser,
  x: Pick<PlanSubject, "isActive" | "endDate" | "offeringId">,
): Promise<boolean> {
  if (!x.isActive || (x.endDate && x.endDate < nowIndia().date) || !hasPermission(session, "assignments.material.add")) return false;
  return canManageOfferingTeaching(session, x.offeringId);
}

/**
 * Of subjects taught in two years: the units each batch has in the lesson plan
 * of the other year, by subject. They are not expected in this one.
 */
export async function listUnitsPlannedElsewhere(offeringIds: readonly number[]): Promise<Map<number, Set<number>>> {
  const out = new Map<number, Set<number>>();
  if (offeringIds.length === 0) return out;
  const own = await db
    .select({ offeringId: courseOffering.offeringId, batchId: courseOffering.batchId, courseId: curriculumCourse.courseId })
    .from(courseOffering)
    .innerJoin(curriculumCourse, eq(courseOffering.ccId, curriculumCourse.ccId))
    .where(inArray(courseOffering.offeringId, [...offeringIds]));
  const planned = await db
    .selectDistinct({
      offeringId: lessonPlan.offeringId,
      unitId: lessonPlan.unitId,
      batchId: courseOffering.batchId,
      courseId: curriculumCourse.courseId,
    })
    .from(lessonPlan)
    .innerJoin(courseOffering, eq(lessonPlan.offeringId, courseOffering.offeringId))
    .innerJoin(curriculumCourse, eq(courseOffering.ccId, curriculumCourse.ccId))
    .where(and(eq(lessonPlan.isActive, 1), inArray(courseOffering.batchId, own.length > 0 ? [...new Set(own.map((x) => x.batchId))] : [0])));
  for (const x of own) {
    const same = planned.filter((p) => p.batchId === x.batchId && p.courseId === x.courseId);
    const here = new Set(same.filter((p) => p.offeringId === x.offeringId).map((p) => p.unitId));
    const other = same.filter((p) => p.offeringId !== x.offeringId && !here.has(p.unitId));
    if (other.length > 0) out.set(x.offeringId, new Set(other.map((p) => p.unitId)));
  }
  return out;
}

/** The same subject of other batches and years that has materials, the latest year first. */
export async function listMaterialsToCopy(x: PlanSubject): Promise<Array<{ offeringId: number; label: string; materials: Material[] }>> {
  const others = await db
    .select({ offeringId: courseOffering.offeringId, batchName: batch.name, ayLabel: academicYear.label })
    .from(courseOffering)
    .innerJoin(batch, eq(courseOffering.batchId, batch.batchId))
    .innerJoin(academicYear, eq(courseOffering.ayId, academicYear.ayId))
    .innerJoin(curriculumCourse, eq(courseOffering.ccId, curriculumCourse.ccId))
    .where(and(eq(curriculumCourse.courseId, x.courseId), ne(courseOffering.offeringId, x.offeringId)))
    .orderBy(desc(academicYear.startDate), asc(batch.name));
  const { materials } = await listMaterials(others.map((o) => o.offeringId));
  return others
    .map((o) => ({
      offeringId: o.offeringId,
      label: `${o.batchName}, ${o.ayLabel}`,
      materials: materials.filter((m) => m.offeringId === o.offeringId),
    }))
    .filter((o) => o.materials.length > 0);
}

/** Logins of the students a subject of a batch is taught to. */
export async function listSubjectStudents(x: { batchId: number; ayId: number }): Promise<number[]> {
  const rows = await db
    .select({ userId: student.userId })
    .from(enrollment)
    .innerJoin(student, eq(enrollment.studentId, student.studentId))
    .where(and(eq(enrollment.batchId, x.batchId), eq(enrollment.ayId, x.ayId), eq(enrollment.status, "active")));
  return rows.flatMap((r) => r.userId ?? []);
}

// ---- The student's side --------------------------------------------------------------

export type StudentYear = { ayId: number; batchId: number; ayLabel: string; batchName: string; yearNo: number };

/** Every year a student studied, the present one first. */
export async function listStudentYears(userId: number): Promise<StudentYear[]> {
  const rows = await db
    .select({
      ayId: enrollment.ayId,
      batchId: enrollment.batchId,
      ayLabel: academicYear.label,
      batchName: batch.name,
      yearNo: enrollment.yearNo,
      status: enrollment.status,
    })
    .from(student)
    .innerJoin(enrollment, eq(student.studentId, enrollment.studentId))
    .innerJoin(batch, eq(enrollment.batchId, batch.batchId))
    .innerJoin(academicYear, eq(enrollment.ayId, academicYear.ayId))
    .where(and(eq(student.userId, userId), ne(enrollment.status, "dropped")))
    .orderBy(desc(enrollment.yearNo), desc(enrollment.enrollmentId));
  return [...rows.filter((x) => x.status === "active"), ...rows.filter((x) => x.status !== "active")].map((x) => ({
    ayId: x.ayId,
    batchId: x.batchId,
    ayLabel: x.ayLabel,
    batchName: x.batchName,
    yearNo: x.yearNo,
  }));
}

/** The subjects of a batch in a year, as its students see them. */
export async function listStudentSubjects(x: { batchId: number; ayId: number }) {
  return db
    .select({
      offeringId: courseOffering.offeringId,
      courseId: curriculumCourse.courseId,
      code: course.code,
      title: course.title,
    })
    .from(courseOffering)
    .innerJoin(curriculumCourse, eq(courseOffering.ccId, curriculumCourse.ccId))
    .innerJoin(course, eq(curriculumCourse.courseId, course.courseId))
    .where(and(eq(courseOffering.batchId, x.batchId), eq(courseOffering.ayId, x.ayId), eq(courseOffering.isActive, 1)))
    .orderBy(asc(curriculumCourse.sortOrder), asc(course.code));
}
