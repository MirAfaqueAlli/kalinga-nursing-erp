import type { SessionUser } from "@/lib/auth";

/**
 * Reconciles C2 `structure.*` permission codes with the repo's canonical
 * `core.*`, `student.batch.*`, and `staff.designation.*` codes so both naming
 * conventions work identically without creating duplicate DB permission rows.
 */
export const PERMISSION_ALIASES: Record<string, string> = {
  "structure.institution.view": "core.institution.view",
  "structure.institution.edit": "core.institution.edit",
  "structure.department.view": "core.department.view",
  "structure.department.create": "core.department.add",
  "structure.department.edit": "core.department.edit",
  "structure.department.deactivate": "core.department.deactivate",
  "structure.programme.view": "core.programme.view",
  "structure.programme.create": "core.programme.add",
  "structure.programme.edit": "core.programme.edit",
  "structure.programme.deactivate": "core.programme.deactivate",
  "structure.academic_year.view": "core.academic-year.view",
  "structure.academic-year.view": "core.academic-year.view",
  "structure.academic_year.create": "core.academic-year.add",
  "structure.academic-year.create": "core.academic-year.add",
  "structure.academic_year.edit": "core.academic-year.edit",
  "structure.academic-year.edit": "core.academic-year.edit",
  "structure.batch.view": "student.batch.view",
  "structure.batch.create": "student.batch.add",
  "structure.batch.edit": "student.batch.edit",
  "structure.batch.deactivate": "student.batch.deactivate",
  "structure.section.view": "student.batch.view",
  "structure.section.create": "student.batch.add",
  "structure.section.edit": "student.batch.edit",
  "structure.section.deactivate": "student.batch.deactivate",
  "structure.designation.view": "staff.designation.view",
  "structure.designation.create": "staff.designation.add",
  "structure.designation.edit": "staff.designation.edit",
  "structure.designation.deactivate": "staff.designation.deactivate",
  "structure.overview.view": "core.structure.view",
};

export function resolvePermissionCode(code: string): string {
  return PERMISSION_ALIASES[code] ?? code;
}

export function hasPermission(
  user: Pick<SessionUser, "isSuper" | "permissions"> | null | undefined,
  code: string,
): boolean {
  if (!user) return false;
  if (user.isSuper) return true;
  const canonical = resolvePermissionCode(code);
  return user.permissions.includes(code) || user.permissions.includes(canonical);
}

export function hasAnyPermission(
  user: Pick<SessionUser, "isSuper" | "permissions"> | null | undefined,
  codes: readonly string[],
): boolean {
  if (!user) return false;
  if (user.isSuper) return true;
  return codes.some((code) => hasPermission(user, code));
}
