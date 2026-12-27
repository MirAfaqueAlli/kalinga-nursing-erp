/**
 * Rules for editing roles on the Roles & Permissions page. Pure: no database.
 */

import { PERMISSION_DESCRIPTIONS, ROLE_NAMES, ROLE_PERMISSIONS } from "@/lib/permissions";

/** Plain titles for permission modules, in the order the page shows them. */
export const MODULE_TITLES: ReadonlyArray<[string, string]> = [
  ["core", "Setup & administration"],
  ["staff", "Staff"],
  ["student", "Students & admissions"],
  ["curriculum", "Curriculum"],
  ["academics", "Classes & timetable"],
  ["assignments", "Lesson plans & study materials"],
  ["attendance", "Attendance"],
  ["hours", "Hours tracking"],
  ["clinical", "Clinical training"],
  ["exams", "Exams & results"],
  ["fees", "Fees"],
  ["library", "Library"],
  ["communication", "Notices"],
  ["grievance", "Grievances"],
  ["discipline", "Discipline"],
  ["feedback", "Feedback"],
  ["training", "Add-on training"],
  ["internship", "Internship"],
];

export function moduleTitle(module: string): string {
  return MODULE_TITLES.find(([m]) => m === module)?.[1] ?? module.replace(/^\w/, (c) => c.toUpperCase());
}

/** The permission's plain description, without internal column or code names. */
export function permissionLabel(code: string, description?: string | null): string {
  const text = (description ?? PERMISSION_DESCRIPTIONS[code] ?? code)
    .replace(/\s*\([^)]*[_.][^)]*\)/g, "")
    .trim();
  return text || code;
}

/** Roles the ERP creates; their names are used by the code and can't change. */
export function isBuiltInRole(name: string): boolean {
  return (ROLE_NAMES as readonly string[]).includes(name);
}

/** The built-in default permissions of a role, or null for custom roles. */
export function defaultPermissionsFor(name: string): readonly string[] | null {
  return isBuiltInRole(name) ? (ROLE_PERMISSIONS[name] ?? null) : null;
}

export function sameSet(a: Iterable<string>, b: Iterable<string>): boolean {
  const x = new Set(a);
  const y = new Set(b);
  return x.size === y.size && [...x].every((c) => y.has(c));
}

/** Permissions only a Super Admin may give: managing logins and roles. */
export function isAdminOnlyPermission(code: string): boolean {
  return code.startsWith("core.user.") || code.startsWith("core.role.");
}

/**
 * Why the person may not make this change, or null when they may. Super
 * Admins may do anything. Others can't change a role they hold, can't give
 * login or role management, and can give only permissions they have.
 */
export function roleChangeProblem(params: {
  actorIsSuper: boolean;
  actorRoleNames: readonly string[];
  actorPermissions: readonly string[];
  roleName: string;
  /** Permissions the change would newly give. */
  adding: readonly string[];
}): string | null {
  if (params.actorIsSuper) return null;
  if (params.actorRoleNames.includes(params.roleName)) {
    return "You can't change a role you hold yourself. Ask a Super Admin.";
  }
  if (params.adding.some(isAdminOnlyPermission)) {
    return "Only a Super Admin can give permissions to manage logins or roles.";
  }
  const mine = new Set(params.actorPermissions);
  const missing = params.adding.filter((c) => !mine.has(c));
  if (missing.length > 0) {
    return `You can only give permissions you have yourself. Not yours: ${missing
      .slice(0, 5)
      .map((c) => permissionLabel(c))
      .join("; ")}${missing.length > 5 ? ` and ${missing.length - 5} more` : ""}.`;
  }
  return null;
}
