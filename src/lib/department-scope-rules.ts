// Which departments a user may act for. Pure: no database access.
//
// Each department task has two permissions: one for every department (held by
// the Principal, Vice-Principal or office) and a ".department" one that covers
// only the departments the user heads (`department.head_user_id`).

export const LEAVE_APPROVE_DEPARTMENT = "staff.leave.approve.department";
/**
 * Who may open other people's leave: those who decide it, file it for others or
 * keep the balances. `staff.leave.view` alone doesn't: faculty hold it, and
 * reasons and documents are private.
 */
export const STAFF_LEAVE_DESK = [
  "staff.leave.approve",
  LEAVE_APPROVE_DEPARTMENT,
  "staff.leave.approve_principal",
  "staff.leave.add_any",
  "staff.leave.add.department",
  "staff.leave.balance.manage",
] as const;
export const OFFERING_DEPARTMENT = "academics.offering.department";
/** Edit staff records (not logins) of departments one heads; `staff.profile.edit` covers every one. */
export const PROFILE_EDIT_DEPARTMENT = "staff.profile.edit.department";
/** File leave on behalf of any staff member. Anyone with `staff.leave.add` files their own. */
export const LEAVE_ADD_ANY = "staff.leave.add_any";
/** File leave on behalf of staff of departments one heads. */
export const LEAVE_ADD_DEPARTMENT = "staff.leave.add.department";
/** Rename departments one heads. Setting a head stays with `core.department.edit`. */
export const DEPARTMENT_EDIT_DEPARTMENT = "core.department.edit.department";
/** Add courses; edit courses and syllabus units used only by programmes of departments one heads. */
export const COURSE_DEPARTMENT = "curriculum.course.department";
/** Add to and edit the curriculum of programmes of departments one heads. */
export const CURRICULUM_DEPARTMENT = "curriculum.curriculum.department";
export const STAFF_ATTENDANCE_DEPARTMENT = "staff.attendance.edit.department";
export const ATTENDANCE_WARNING_DEPARTMENT = "attendance.warning.send.department";
export const HOURS_EDIT_DEPARTMENT = "hours.record.edit.department";
export const CLINICAL_ATTENDANCE_DEPARTMENT = "clinical.attendance.department";
export const LOGBOOK_DEPARTMENT = "clinical.logbook.department";
export const ASSESSMENT_DEPARTMENT = "clinical.assessment.department";
export const INTERNSHIP_DEPARTMENT = "internship.record.department";

/** Every given department is in scope (an empty list is not). */
export function allDeptsInScope(scope: DepartmentScope, deptIds: readonly (number | null | undefined)[]): boolean {
  if (scope.all) return true;
  return deptIds.length > 0 && deptIds.every((d) => d != null && scope.deptIds.has(d));
}

export type DepartmentScope = {
  /** Every department. */
  all: boolean;
  /** Departments the user heads and may act for (empty when `all`). */
  deptIds: ReadonlySet<number>;
};

export function buildDepartmentScope(params: {
  hasAny: boolean;
  hasOwn: boolean;
  headedDeptIds: readonly number[];
}): DepartmentScope {
  if (params.hasAny) return { all: true, deptIds: new Set() };
  if (!params.hasOwn) return { all: false, deptIds: new Set() };
  return { all: false, deptIds: new Set(params.headedDeptIds) };
}

export function deptInScope(scope: DepartmentScope, deptId: number | null | undefined): boolean {
  if (scope.all) return true;
  return deptId != null && scope.deptIds.has(deptId);
}

export function deptScopeHasAny(scope: DepartmentScope): boolean {
  return scope.all || scope.deptIds.size > 0;
}

export const NOT_YOUR_DEPARTMENT = "You can do this only for departments you head.";

/**
 * Who may decide a staff leave at its current stage. Returns why not, or null.
 *
 * - Nobody decides their own leave (except a super user).
 * - First stage (`pending`): someone whose scope covers the staff member's
 *   department. A head acts only for departments they head, so a department
 *   without a head goes to the Principal. An every-department approver who is
 *   not Principal still defers to a department's own head.
 * - Second stage (`hod_approved`): Principal approval permission.
 */
export function leaveDecisionError(p: {
  status: string;
  isOwnLeave: boolean;
  isSuper: boolean;
  firstStageInScope: boolean;
  scopeAll: boolean;
  canPrincipal: boolean;
  deptHeadUserId: number | null;
  actorUserId: number;
}): string | null {
  if (p.status !== "pending" && p.status !== "hod_approved") {
    return `Cannot decide a leave in '${p.status}' status.`;
  }
  if (p.isOwnLeave && !p.isSuper) {
    return p.canPrincipal
      ? "You cannot decide your own leave. The admin login decides it."
      : "You cannot decide your own leave. It goes to the Principal.";
  }
  if (p.isSuper) return null;
  if (p.status === "hod_approved") {
    return p.canPrincipal ? null : "Principal approval permission is required for final sign-off.";
  }
  if (!p.firstStageInScope) {
    return p.scopeAll || p.canPrincipal
      ? "You cannot act on this leave."
      : "You can decide leave only for staff of departments you head. Departments without a head go to the Principal.";
  }
  if (p.scopeAll && !p.canPrincipal && p.deptHeadUserId != null && p.deptHeadUserId !== p.actorUserId) {
    return "Only this staff member's Department HOD or Principal can act on this leave.";
  }
  return null;
}

/**
 * Status a staff leave moves to when approved. A long leave approved first by
 * an HOD waits for the Principal ("hod_approved"); the Principal (or a super
 * admin) approves it in one step, which is the whole path when there are no HODs.
 */
export function staffLeaveApprovedStatus(p: {
  status: string;
  requiresPrincipal: boolean;
  actorIsFinal: boolean;
}): "approved" | "hod_approved" {
  return p.status === "pending" && p.requiresPrincipal && !p.actorIsFinal ? "hod_approved" : "approved";
}

/**
 * Year of study a batch is in during an academic year: 1 in its start year.
 * Null when the year falls outside the programme.
 */
export function batchYearOfStudy(batchStartYear: number, ayStartDate: string, durationYears: number): number | null {
  const y = Number(ayStartDate.slice(0, 4)) - batchStartYear + 1;
  return y >= 1 && y <= durationYears ? y : null;
}

/**
 * Department filter of a review page. `raw` is the `deptId` query value:
 * missing means the departments the user heads (all when they head none),
 * "mine" those departments, "" every department, a number that department.
 */
export type DepartmentFilter = { kind: "mine"; deptIds: ReadonlySet<number> } | { kind: "all" } | { kind: "one"; deptId: number };

export function parseDepartmentFilter(raw: string | undefined, headedDeptIds: readonly number[]): DepartmentFilter {
  const heads = headedDeptIds.length > 0;
  if ((raw === undefined || raw === "mine") && heads) return { kind: "mine", deptIds: new Set(headedDeptIds) };
  if (raw && /^\d+$/.test(raw)) return { kind: "one", deptId: Number(raw) };
  return { kind: "all" };
}

export function departmentFilterMatches(f: DepartmentFilter, deptId: number | null | undefined): boolean {
  if (f.kind === "all") return true;
  if (deptId == null) return false;
  return f.kind === "one" ? f.deptId === deptId : f.deptIds.has(deptId);
}

/** The filter's value for links and the select. */
export function departmentFilterValue(f: DepartmentFilter): string {
  return f.kind === "mine" ? "mine" : f.kind === "one" ? String(f.deptId) : "";
}
