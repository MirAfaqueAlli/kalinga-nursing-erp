// Who may see and act on a student's leave request. Pure: no database access.
//
// A request belongs to the student's batch. The batch Coordinator decides the
// first step. When a batch has no Coordinator yet, the head of the programme's
// department decides it instead. The Principal level (and super admins) may act
// on any request. Office roles that only view or file requests see every batch
// through `student.leave.view_all`.

export const STUDENT_LEAVE_VIEW_ALL = "student.leave.view_all";

export type LeaveActor = {
  userId: number;
  staffId: number | null;
  isSuper: boolean;
  canApprove: boolean; // student.leave.approve
  canPrincipal: boolean; // student.leave.approve_principal
  canCancelAny: boolean; // student.leave.cancel
  canViewAll: boolean; // student.leave.view_all
};

export type LeaveBatchOwners = {
  coordinatorStaffId: number | null;
  deptHeadUserId: number | null;
};

/** The actor is the person who takes the first decision for this batch. */
export function isBatchLeaveOwner(actor: LeaveActor, owners: LeaveBatchOwners): boolean {
  if (owners.coordinatorStaffId != null) {
    return actor.staffId != null && owners.coordinatorStaffId === actor.staffId;
  }
  return owners.deptHeadUserId != null && owners.deptHeadUserId === actor.userId;
}

/** The actor heads the department this batch belongs to. */
function headsDepartment(actor: LeaveActor, owners: LeaveBatchOwners): boolean {
  return owners.deptHeadUserId != null && owners.deptHeadUserId === actor.userId;
}

/** Whether the request shows in the actor's queue. */
export function canSeeLeaveRequest(actor: LeaveActor, owners: LeaveBatchOwners): boolean {
  if (actor.isSuper || actor.canPrincipal || actor.canViewAll) return true;
  return isBatchLeaveOwner(actor, owners) || headsDepartment(actor, owners);
}

export type LeaveDecisionCheck = { ok: true } | { ok: false; reason: string };

export function checkLeaveDecision(
  actor: LeaveActor,
  owners: LeaveBatchOwners,
  status: string,
): LeaveDecisionCheck {
  if (status === "coordinator_approved") {
    if (actor.isSuper || actor.canPrincipal) return { ok: true };
    return {
      ok: false,
      reason: "Principal approval permission is required for leaves exceeding the threshold.",
    };
  }
  if (status !== "pending") {
    return { ok: false, reason: `Cannot decide a leave in '${status}' status.` };
  }
  if (actor.isSuper || actor.canPrincipal) return { ok: true };
  if (actor.canApprove && isBatchLeaveOwner(actor, owners)) return { ok: true };
  if (owners.coordinatorStaffId != null) {
    return {
      ok: false,
      reason: "Only this batch's Coordinator or the Principal can act on this leave request.",
    };
  }
  return {
    ok: false,
    reason:
      "This batch has no Coordinator yet, so only its department head or the Principal can act on this request. Ask the office to assign a Coordinator to the batch.",
  };
}

/** The Principal level (and super admins): their approval is the last one. */
export function isFinalLeaveApprover(actor: LeaveActor): boolean {
  return actor.isSuper || actor.canPrincipal;
}

/**
 * Status a request moves to when approved. A long leave approved by the
 * Coordinator still waits for the Principal; the Principal approves in one step.
 */
export function studentLeaveApprovedStatus(
  actor: LeaveActor,
  request: { status: string; requiresPrincipal: boolean },
): "approved" | "coordinator_approved" {
  return request.status === "pending" && request.requiresPrincipal && !isFinalLeaveApprover(actor)
    ? "coordinator_approved"
    : "approved";
}

/** Cancelling: the student themself, the office, the Principal level, or the batch's owner. */
export function canCancelLeaveRequest(
  actor: LeaveActor,
  owners: LeaveBatchOwners,
  isStudentOwner: boolean,
): boolean {
  if (isStudentOwner) return true;
  if (actor.isSuper || actor.canPrincipal || actor.canCancelAny) return true;
  return actor.canApprove && isBatchLeaveOwner(actor, owners);
}

/** A student takes back their own leave until the day before it starts; later it is with the college. */
export function ownStudentLeaveCancelError(p: { status: string; fromDate: string; today: string }): string | null {
  if (p.status === "rejected" || p.status === "cancelled") return `This leave is already ${p.status}.`;
  if (p.fromDate <= p.today) return "This leave has already started. Ask your batch coordinator or the office to cancel it.";
  return null;
}
