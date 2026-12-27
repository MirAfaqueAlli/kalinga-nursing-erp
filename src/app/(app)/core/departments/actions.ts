"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { db, withTransaction } from "@/db";
import { department, staff, userAccount, userRole } from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import { requireAnyPermission, requirePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { isDuplicate } from "@/lib/db-errors";
import { getHodRoleId } from "@/lib/department-heads";
import {
  DEPARTMENT_EDIT_DEPARTMENT,
  deptInScope,
  getDepartmentScope,
  NOT_YOUR_DEPARTMENT,
} from "@/lib/department-scope";

const PAGE = "/core/departments";

function withMessage(path: string, key: "error" | "notice", message: string): string {
  const clean = path.replace(/[?&](error|notice)=[^&]*/g, "").replace(/\?&/, "?");
  const sep = clean.includes("?") ? "&" : "?";
  return `${clean}${sep}${key}=${encodeURIComponent(message)}`;
}

function resolveTarget(formData: FormData): string {
  const raw = formData.get("returnTo");
  return typeof raw === "string" && raw.startsWith("/") && !raw.startsWith("//") ? raw : PAGE;
}

/** Where to land after an action: a same-site path from the form, else this page. */
function err(target: string, message: string): never {
  redirect(withMessage(target, "error", message));
}

function ok(target: string, message: string): never {
  redirect(withMessage(target, "notice", message));
}

function refresh() {
  revalidatePath(PAGE);
  revalidatePath("/core/structure");
  revalidatePath("/core");
}

export async function renameDepartment(formData: FormData): Promise<void> {
  const session = await requireAnyPermission(["core.department.edit", DEPARTMENT_EDIT_DEPARTMENT]);
  const target = resolveTarget(formData);
  const deptId = Number(formData.get("deptId"));
  const name = String(formData.get("name") ?? "").trim();
  if (!deptId) err(target, "Department id is missing.");
  const scope = await getDepartmentScope(session, { any: "core.department.edit", own: DEPARTMENT_EDIT_DEPARTMENT });
  if (!deptInScope(scope, deptId)) err(target, NOT_YOUR_DEPARTMENT);
  if (!name) err(target, "Department name is required.");
  if (name.length > 150) err(target, "Department name is too long.");

  const rows = await db.select().from(department).where(eq(department.deptId, deptId)).limit(1);
  if (rows.length === 0) err(target, "Department not found.");
  const prev = rows[0];
  if (prev.name === name) ok(target, `No changes were made for '${name}'.`);

  try {
    await withTransaction(async (tx) => {
      await tx.update(department).set({ name }).where(eq(department.deptId, deptId));
      await recordAudit(
        {
          userId: session.userId,
          action: "department.rename",
          entityName: "department",
          entityId: deptId,
          oldValue: { name: prev.name },
          newValue: { name },
        },
        tx,
      );
    });
  } catch (error) {
    if (isDuplicate(error)) err(target, "A department with this name already exists.");
    throw error;
  }

  refresh();
  ok(target, `Department renamed to '${name}'.`);
}

/**
 * Set or clear a department's head. Only the every-department right may: a
 * head choosing heads could make themselves head of every department.
 * Picking someone who does not hold the HOD
 * role grants it in the same transaction, but only for sessions that may edit
 * user roles (core.user.edit).
 */
export async function assignDepartmentHead(formData: FormData): Promise<void> {
  const session = await requirePermission("core.department.edit");
  const target = resolveTarget(formData);
  const deptId = Number(formData.get("deptId"));
  const headRaw = String(formData.get("headUserId") ?? "").trim();
  const headUserId = headRaw ? Number(headRaw) : null;
  if (!deptId) err(target, "Department id is missing.");
  if (headRaw && (!Number.isInteger(headUserId) || (headUserId ?? 0) <= 0)) {
    err(target, "Pick a valid person.");
  }

  const rows = await db.select().from(department).where(eq(department.deptId, deptId)).limit(1);
  if (rows.length === 0) err(target, "Department not found.");
  const dept = rows[0];

  if ((dept.headUserId ?? null) === headUserId) {
    ok(target, `No changes were made for '${dept.name}'.`);
  }

  if (headUserId === null) {
    await withTransaction(async (tx) => {
      await tx.update(department).set({ headUserId: null }).where(eq(department.deptId, deptId));
      await recordAudit(
        {
          userId: session.userId,
          action: "department.set_head",
          entityName: "department",
          entityId: deptId,
          oldValue: { headUserId: dept.headUserId },
          newValue: { headUserId: null },
        },
        tx,
      );
    });
    refresh();
    ok(target, `Head removed from '${dept.name}'.`);
  }

  const userRows = await db
    .select({ userId: userAccount.userId, username: userAccount.username, status: userAccount.status })
    .from(userAccount)
    .where(eq(userAccount.userId, headUserId))
    .limit(1);
  if (userRows.length === 0 || userRows[0].status !== "active") {
    err(target, "That person's account is not active.");
  }
  const person = userRows[0];

  const staffRows = await db
    .select({ name: staff.name, staffType: staff.staffType })
    .from(staff)
    .where(and(eq(staff.userId, headUserId), eq(staff.status, "active")))
    .limit(1);
  const displayName = staffRows[0]?.name ?? person.username;

  const hodRoleId = await getHodRoleId();
  const roleRows = hodRoleId
    ? await db
        .select({ userId: userRole.userId })
        .from(userRole)
        .where(and(eq(userRole.userId, headUserId), eq(userRole.roleId, hodRoleId)))
        .limit(1)
    : [];
  const hasHodRole = roleRows.length > 0;

  if (!hasHodRole) {
    const isTeaching = staffRows[0]?.staffType === "teaching";
    if (!isTeaching) err(target, `${displayName} is not teaching staff and does not hold the HOD role.`);
    if (!hodRoleId) err(target, "The HOD role is missing or inactive. Activate it in Roles first.");
    if (!hasPermission(session, "core.user.edit")) {
      err(target, `${displayName} does not hold the HOD role, and you cannot assign roles.`);
    }
  }

  await withTransaction(async (tx) => {
    if (!hasHodRole && hodRoleId) {
      await tx.insert(userRole).values({ userId: headUserId, roleId: hodRoleId });
      await recordAudit(
        {
          userId: session.userId,
          action: "user.role_grant",
          entityName: "user_account",
          entityId: headUserId,
          newValue: { roleId: hodRoleId, role: "HOD", reason: `head of department ${deptId}` },
        },
        tx,
      );
    }
    await tx.update(department).set({ headUserId }).where(eq(department.deptId, deptId));
    await recordAudit(
      {
        userId: session.userId,
        action: "department.set_head",
        entityName: "department",
        entityId: deptId,
        oldValue: { headUserId: dept.headUserId },
        newValue: { headUserId },
      },
      tx,
    );
  });

  refresh();
  if (!hasHodRole) revalidatePath("/core/users");
  ok(target, 
    `${displayName} is now head of '${dept.name}'${hasHodRole ? "" : " and has been given the HOD role"}.`,
  );
}
