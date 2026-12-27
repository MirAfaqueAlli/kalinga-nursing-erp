import { eq, inArray } from "drizzle-orm";

import { db } from "@/db";
import { batch, programme, staff } from "@/db/schema";
import type { SessionUser } from "@/lib/auth";
import { hasAnyPermission, hasPermission } from "@/lib/auth/can";
import { buildBatchScope, type BatchScope } from "@/lib/batch-coordination-rules";
import { listHeadedDeptIds } from "@/lib/department-scope";

export * from "@/lib/batch-coordination-rules";

type Actor = Pick<SessionUser, "userId" | "isSuper" | "permissions">;

/** Batches whose coordinator is this staff member. */
export async function listCoordinatedBatchIds(staffId: number): Promise<number[]> {
  const rows = await db.select({ batchId: batch.batchId }).from(batch).where(eq(batch.coordinatorStaffId, staffId));
  return rows.map((r) => r.batchId);
}

/** Batches whose programme belongs to one of these departments. */
export async function listDepartmentBatchIds(deptIds: readonly number[]): Promise<number[]> {
  if (deptIds.length === 0) return [];
  const rows = await db
    .select({ batchId: batch.batchId })
    .from(batch)
    .innerJoin(programme, eq(batch.programmeId, programme.programmeId))
    .where(inArray(programme.deptId, [...deptIds]));
  return rows.map((r) => r.batchId);
}

/**
 * The batches an actor may act on for one task: all of them with `any`, the
 * ones they coordinate with `own`, and with `department` the batches of the
 * departments they head. Filter pickers and row actions with it, and check it
 * again in the server action.
 */
export async function getBatchScope(
  actor: Actor,
  perms: { any: string | readonly string[]; own: string; department?: string },
): Promise<BatchScope> {
  const anyCodes = typeof perms.any === "string" ? [perms.any] : perms.any;
  const hasAny = hasAnyPermission(actor, anyCodes);
  const hasOwn = hasPermission(actor, perms.own);
  const hasDepartment = !hasAny && perms.department != null && hasPermission(actor, perms.department);
  const rows =
    hasAny || hasOwn || hasDepartment
      ? await db.select({ staffId: staff.staffId }).from(staff).where(eq(staff.userId, actor.userId)).limit(1)
      : [];
  const staffId = rows[0]?.staffId ?? null;
  const [coordinatedBatchIds, departmentBatchIds] = await Promise.all([
    !hasAny && hasOwn && staffId != null ? listCoordinatedBatchIds(staffId) : Promise.resolve([]),
    hasDepartment ? listHeadedDeptIds(actor.userId).then(listDepartmentBatchIds) : Promise.resolve([]),
  ]);
  return buildBatchScope({ hasAny, hasOwn, staffId, coordinatedBatchIds, hasDepartment, departmentBatchIds });
}
