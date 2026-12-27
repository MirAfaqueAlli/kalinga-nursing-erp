/**
 * Department head (HOD) candidates.
 *
 * A candidate is an active user account that either already holds the active
 * "HOD" role, or is linked to an active teaching staff profile. Teaching staff
 * without the role can still be picked; assigning them grants the HOD role
 * (only for sessions that may edit user roles).
 */
import { and, eq, inArray, isNotNull } from "drizzle-orm";

import { db } from "@/db";
import { department, designation, role, staff, userAccount, userRole } from "@/db/schema";
import {
  buildHeadCandidates,
  HOD_ROLE_NAME,
  type HeadCandidate,
  type HeadCandidateRow,
} from "@/lib/department-head-rules";

export type { HeadCandidate } from "@/lib/department-head-rules";

export async function getHodRoleId(): Promise<number | null> {
  const rows = await db
    .select({ roleId: role.roleId })
    .from(role)
    .where(and(eq(role.name, HOD_ROLE_NAME), eq(role.isActive, 1)))
    .limit(1);
  return rows[0]?.roleId ?? null;
}

export async function listHeadCandidates(
  departments: { deptId: number; name: string; headUserId: number | null }[],
): Promise<HeadCandidate[]> {
  const hodRoleId = await getHodRoleId();

  const [staffRows, hodRows] = await Promise.all([
    db
      .select({
        userId: userAccount.userId,
        username: userAccount.username,
        staffName: staff.name,
        designation: designation.title,
        deptId: staff.deptId,
        deptName: department.name,
      })
      .from(staff)
      .innerJoin(userAccount, eq(userAccount.userId, staff.userId))
      .innerJoin(designation, eq(designation.designationId, staff.designationId))
      .innerJoin(department, eq(department.deptId, staff.deptId))
      .where(
        and(
          isNotNull(staff.userId),
          eq(staff.status, "active"),
          eq(staff.staffType, "teaching"),
          eq(userAccount.status, "active"),
        ),
      ),
    hodRoleId
      ? db
          .select({ userId: userAccount.userId, username: userAccount.username })
          .from(userRole)
          .innerJoin(userAccount, eq(userAccount.userId, userRole.userId))
          .where(and(eq(userRole.roleId, hodRoleId), eq(userAccount.status, "active")))
      : Promise.resolve([] as { userId: number; username: string }[]),
  ]);

  const hodIds = new Set(hodRows.map((r) => r.userId));

  // HOD-role holders without a staff profile still need their staff details
  // if any exist (e.g. non-teaching); fetch names for those few.
  const missing = hodRows.filter((h) => !staffRows.some((s) => s.userId === h.userId));
  const missingStaff = missing.length
    ? await db
        .select({
          userId: staff.userId,
          staffName: staff.name,
          designation: designation.title,
          deptId: staff.deptId,
          deptName: department.name,
        })
        .from(staff)
        .innerJoin(designation, eq(designation.designationId, staff.designationId))
        .innerJoin(department, eq(department.deptId, staff.deptId))
        .where(
          and(
            inArray(
              staff.userId,
              missing.map((m) => m.userId),
            ),
            eq(staff.status, "active"),
          ),
        )
    : [];

  const rows: HeadCandidateRow[] = [
    ...staffRows.map((s) => ({ ...s, hasHodRole: hodIds.has(s.userId) })),
    ...missing.map((h) => {
      const s = missingStaff.find((m) => m.userId === h.userId);
      return {
        userId: h.userId,
        username: h.username,
        staffName: s?.staffName ?? null,
        designation: s?.designation ?? null,
        deptId: s?.deptId ?? null,
        deptName: s?.deptName ?? null,
        hasHodRole: true,
      };
    }),
  ];

  return buildHeadCandidates(rows, departments);
}
