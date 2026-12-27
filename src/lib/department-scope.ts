import { and, desc, eq, inArray } from "drizzle-orm";

import { db } from "@/db";
import { batch, courseOffering, department, enrollment, programme, staff } from "@/db/schema";
import type { SessionUser } from "@/lib/auth";
import { hasAnyPermission, hasPermission } from "@/lib/auth/can";
import {
  buildDepartmentScope,
  deptInScope,
  parseDepartmentFilter,
  type DepartmentFilter,
  type DepartmentScope,
} from "@/lib/department-scope-rules";

export * from "@/lib/department-scope-rules";

type Actor = Pick<SessionUser, "userId" | "isSuper" | "permissions">;

/** Active departments whose head is this user. */
export async function listHeadedDeptIds(userId: number): Promise<number[]> {
  const rows = await db
    .select({ deptId: department.deptId })
    .from(department)
    .where(and(eq(department.headUserId, userId), eq(department.isActive, 1)));
  return rows.map((r) => r.deptId);
}

/**
 * The departments an actor may act for in one task: all of them with `any`,
 * or the ones they head with `own`. Filter pickers and row actions with it,
 * and check it again in the server action.
 */
export async function getDepartmentScope(
  actor: Actor,
  perms: { any: string | readonly string[]; own: string },
): Promise<DepartmentScope> {
  const anyCodes = typeof perms.any === "string" ? [perms.any] : perms.any;
  const hasAny = hasAnyPermission(actor, anyCodes);
  const hasOwn = hasPermission(actor, perms.own);
  return buildDepartmentScope({
    hasAny,
    hasOwn,
    headedDeptIds: !hasAny && hasOwn ? await listHeadedDeptIds(actor.userId) : [],
  });
}

/** Whether one task's every-department right, or the departments the actor heads, cover `deptId`. */
export async function coversDepartment(
  actor: Actor,
  perms: { any: string | readonly string[]; own: string },
  deptId: number | null | undefined,
): Promise<boolean> {
  return deptInScope(await getDepartmentScope(actor, perms), deptId);
}

/** Department of a staff member. */
export async function staffDeptId(staffId: number): Promise<number | null> {
  const [r] = await db.select({ deptId: staff.deptId }).from(staff).where(eq(staff.staffId, staffId)).limit(1);
  return r?.deptId ?? null;
}

/** Department of a batch: its programme's. */
export async function batchDeptId(batchId: number): Promise<number | null> {
  const [r] = await db
    .select({ deptId: programme.deptId })
    .from(batch)
    .innerJoin(programme, eq(batch.programmeId, programme.programmeId))
    .where(eq(batch.batchId, batchId))
    .limit(1);
  return r?.deptId ?? null;
}

/** Department of a course offering: its batch's programme's. */
export async function offeringDeptId(offeringId: number): Promise<number | null> {
  const [r] = await db
    .select({ deptId: programme.deptId })
    .from(courseOffering)
    .innerJoin(batch, eq(courseOffering.batchId, batch.batchId))
    .innerJoin(programme, eq(batch.programmeId, programme.programmeId))
    .where(eq(courseOffering.offeringId, offeringId))
    .limit(1);
  return r?.deptId ?? null;
}

/** A review page's department filter, plus what its select needs. */
export async function resolveDepartmentFilter(
  userId: number,
  raw: string | string[] | undefined,
): Promise<{ filter: DepartmentFilter; headsSome: boolean; departments: { deptId: number; name: string }[] }> {
  const [headed, departments] = await Promise.all([
    listHeadedDeptIds(userId),
    db
      .select({ deptId: department.deptId, name: department.name })
      .from(department)
      .where(eq(department.isActive, 1))
      .orderBy(department.name),
  ]);
  return {
    filter: parseDepartmentFilter(typeof raw === "string" ? raw : undefined, headed),
    headsSome: headed.length > 0,
    departments,
  };
}

/** Department of each enrollment: its batch's programme's. Unknown ids are left out. */
export async function enrollmentDeptIds(enrollmentIds: readonly number[]): Promise<Map<number, number>> {
  const ids = [...new Set(enrollmentIds)].filter((n) => Number.isInteger(n) && n > 0);
  if (ids.length === 0) return new Map();
  const rows = await db
    .select({ enrollmentId: enrollment.enrollmentId, deptId: programme.deptId })
    .from(enrollment)
    .innerJoin(batch, eq(enrollment.batchId, batch.batchId))
    .innerJoin(programme, eq(batch.programmeId, programme.programmeId))
    .where(inArray(enrollment.enrollmentId, ids));
  return new Map(rows.map((r) => [r.enrollmentId, r.deptId]));
}

/** Department of a student: the programme of their latest enrollment. */
export async function studentDeptId(studentId: number): Promise<number | null> {
  const [r] = await db
    .select({ deptId: programme.deptId })
    .from(enrollment)
    .innerJoin(batch, eq(enrollment.batchId, batch.batchId))
    .innerJoin(programme, eq(batch.programmeId, programme.programmeId))
    .where(eq(enrollment.studentId, studentId))
    .orderBy(desc(enrollment.enrollmentId))
    .limit(1);
  return r?.deptId ?? null;
}

/** Whether every one of these enrollments belongs to a department in scope. */
export async function enrollmentsInScope(scope: DepartmentScope, enrollmentIds: readonly number[]): Promise<boolean> {
  if (scope.all) return true;
  const ids = [...new Set(enrollmentIds)];
  const depts = await enrollmentDeptIds(ids);
  return ids.length > 0 && ids.every((id) => depts.has(id) && scope.deptIds.has(depts.get(id)!));
}
