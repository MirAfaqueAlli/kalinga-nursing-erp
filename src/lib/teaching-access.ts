import { and, eq, inArray } from "drizzle-orm";

import { db } from "@/db";
import {
  batch,
  courseOffering,
  offeringFaculty,
  programme,
  staff,
  substitution,
  timetableSlot,
} from "@/db/schema";
import type { SessionUser } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { listHeadedDeptIds } from "@/lib/department-scope";
import {
  decideTeachingAccess,
  scopeIncludes,
  staffCoversSlot,
  type TeachingScope,
} from "@/lib/teaching-access-rules";

/** Take or archive attendance for any class. */
export const ATTENDANCE_TAKE_ANY = "attendance.session.take_any";
/** Take or archive attendance for classes of departments one heads. */
export const ATTENDANCE_TAKE_DEPARTMENT = "attendance.session.take.department";
/** Edit, lock and unlock locked registers of any class. */
export const ATTENDANCE_EDIT_LOCKED = "attendance.session.edit_locked";
/** Edit, lock and unlock locked registers of classes of departments one heads. */
export const ATTENDANCE_EDIT_LOCKED_DEPARTMENT = "attendance.session.edit_locked.department";
/** Lesson plans, study materials and marks for any offering. */
export const TEACHING_MANAGE_ANY = "assignments.offering.manage_any";
/** Lesson plans, study materials and marks for offerings of departments one heads. */
export const TEACHING_MANAGE_DEPARTMENT = "assignments.offering.department";

/** The department-only permission that goes with each every-class one. */
const DEPARTMENT_VARIANT: Record<string, string> = {
  [ATTENDANCE_TAKE_ANY]: ATTENDANCE_TAKE_DEPARTMENT,
  [TEACHING_MANAGE_ANY]: TEACHING_MANAGE_DEPARTMENT,
  [ATTENDANCE_EDIT_LOCKED]: ATTENDANCE_EDIT_LOCKED_DEPARTMENT,
};

type Actor = Pick<SessionUser, "userId" | "isSuper" | "permissions">;

async function staffIdForUser(userId: number): Promise<number | null> {
  const rows = await db
    .select({ staffId: staff.staffId })
    .from(staff)
    .where(eq(staff.userId, userId))
    .limit(1);
  return rows[0]?.staffId ?? null;
}

/** Offerings a staff member coordinates or is active faculty on. */
export async function listTaughtOfferingIds(staffId: number): Promise<number[]> {
  const [fac, coord] = await Promise.all([
    db
      .select({ offeringId: offeringFaculty.offeringId })
      .from(offeringFaculty)
      .where(and(eq(offeringFaculty.staffId, staffId), eq(offeringFaculty.isActive, 1))),
    db
      .select({ offeringId: courseOffering.offeringId })
      .from(courseOffering)
      .where(eq(courseOffering.coordinatorStaffId, staffId)),
  ]);
  return [...new Set([...fac, ...coord].map((r) => r.offeringId))];
}

/** Offerings of batches whose programme belongs to one of these departments. */
export async function listDepartmentOfferingIds(deptIds: readonly number[]): Promise<number[]> {
  if (deptIds.length === 0) return [];
  const rows = await db
    .select({ offeringId: courseOffering.offeringId })
    .from(courseOffering)
    .innerJoin(batch, eq(courseOffering.batchId, batch.batchId))
    .innerJoin(programme, eq(batch.programmeId, programme.programmeId))
    .where(inArray(programme.deptId, [...deptIds]));
  return rows.map((r) => r.offeringId);
}

/** Offerings of the batches this staff member coordinates. */
async function listCoordinatedOfferingIds(staffId: number): Promise<number[]> {
  const rows = await db
    .select({ offeringId: courseOffering.offeringId })
    .from(courseOffering)
    .innerJoin(batch, eq(courseOffering.batchId, batch.batchId))
    .where(eq(batch.coordinatorStaffId, staffId));
  return rows.map((r) => r.offeringId);
}

/** Offerings the actor reaches through the department-only variant of `anyPermission`. */
export async function headedOfferingIds(actor: Actor, anyPermission: string): Promise<number[]> {
  const departmentPermission = DEPARTMENT_VARIANT[anyPermission];
  if (!departmentPermission || !hasPermission(actor, departmentPermission)) return [];
  return listDepartmentOfferingIds(await listHeadedDeptIds(actor.userId));
}

/**
 * The offerings an actor may act on for one kind of work. `anyPermission` is
 * ATTENDANCE_TAKE_ANY or TEACHING_MANAGE_ANY. Without it: the offerings they
 * teach, plus those of departments they head when they hold the department
 * variant. Use it to filter pickers and row actions; use the can… functions
 * below to enforce in server actions.
 */
export async function getTeachingScope(
  actor: Actor,
  anyPermission: string,
): Promise<TeachingScope> {
  const staffId = await staffIdForUser(actor.userId);
  if (hasPermission(actor, anyPermission)) return { all: true, staffId };
  const [taught, headed] = await Promise.all([
    staffId ? listTaughtOfferingIds(staffId) : Promise.resolve([]),
    headedOfferingIds(actor, anyPermission),
  ]);
  return { all: false, staffId, offeringIds: new Set([...taught, ...headed]) };
}

/**
 * Whose saved attendance an actor may still correct when the time for it is
 * over: every class with ATTENDANCE_EDIT_LOCKED, else the classes of batches
 * they coordinate, and of departments they head with the department variant.
 * Teaching a class does not count.
 */
export async function getLockedEditScope(actor: Actor): Promise<TeachingScope> {
  const staffId = await staffIdForUser(actor.userId);
  if (hasPermission(actor, ATTENDANCE_EDIT_LOCKED)) return { all: true, staffId };
  const [coordinated, headed] = await Promise.all([
    staffId !== null ? listCoordinatedOfferingIds(staffId) : [],
    headedOfferingIds(actor, ATTENDANCE_EDIT_LOCKED),
  ]);
  return { all: false, staffId, offeringIds: new Set([...coordinated, ...headed]) };
}

export async function canEditLockedAttendance(actor: Actor, offeringId: number): Promise<boolean> {
  return scopeIncludes(await getLockedEditScope(actor), offeringId);
}

export { scopeIncludes };

/** Lesson plans, study materials and marks. */
export async function canManageOfferingTeaching(
  actor: Actor,
  offeringId: number,
): Promise<boolean> {
  const scope = await getTeachingScope(actor, TEACHING_MANAGE_ANY);
  return decideTeachingAccess({
    hasAnyPermission: scope.all,
    staffId: scope.staffId,
    teachesOffering: scopeIncludes(scope, offeringId),
  });
}

/**
 * Attendance for one class: an offering, optionally through a timetable slot
 * on a date. A slot's own teacher and its assigned or accepted substitute for
 * that date count, even if they are not on the offering's faculty.
 */
export async function canTakeAttendanceFor(
  actor: Actor,
  target: { offeringId: number; slotId?: number | null; sessionDate: string },
): Promise<boolean> {
  const scope = await getTeachingScope(actor, ATTENDANCE_TAKE_ANY);
  const teachesOffering = scopeIncludes(scope, target.offeringId);
  let coversSlot = false;
  if (!teachesOffering && scope.staffId != null && target.slotId != null) {
    coversSlot = await staffCoversSlotOnDate(
      scope.staffId,
      target.slotId,
      target.offeringId,
      target.sessionDate,
    );
  }
  return decideTeachingAccess({
    hasAnyPermission: scope.all,
    staffId: scope.staffId,
    teachesOffering,
    coversSlot,
  });
}

async function staffCoversSlotOnDate(
  staffId: number,
  slotId: number,
  offeringId: number,
  sessionDate: string,
): Promise<boolean> {
  const [slotRows, subRows] = await Promise.all([
    db
      .select({ offeringId: timetableSlot.offeringId, staffId: timetableSlot.staffId })
      .from(timetableSlot)
      .where(eq(timetableSlot.slotId, slotId))
      .limit(1),
    db
      .select({ staffId: substitution.substituteStaffId, status: substitution.status })
      .from(substitution)
      .where(and(eq(substitution.slotId, slotId), eq(substitution.subDate, sessionDate)))
      .limit(1),
  ]);
  const slot = slotRows[0];
  if (!slot) return false;
  return staffCoversSlot({
    staffId,
    slotStaffId: slot.staffId,
    slotOfferingId: slot.offeringId,
    offeringId,
    substitute: subRows[0] ?? null,
  });
}
