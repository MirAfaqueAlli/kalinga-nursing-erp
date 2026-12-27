import { eq } from "drizzle-orm";

import { db } from "@/db";
import { staff } from "@/db/schema";
import type { SessionUser } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { STUDENT_LEAVE_VIEW_ALL, type LeaveActor } from "@/lib/student-leave-access-rules";

export {
  canCancelLeaveRequest,
  canSeeLeaveRequest,
  checkLeaveDecision,
  isBatchLeaveOwner,
  isFinalLeaveApprover,
  ownStudentLeaveCancelError,
  studentLeaveApprovedStatus,
  STUDENT_LEAVE_VIEW_ALL,
  type LeaveActor,
  type LeaveBatchOwners,
} from "@/lib/student-leave-access-rules";

type Actor = Pick<SessionUser, "userId" | "isSuper" | "permissions">;

export async function getLeaveActor(session: Actor): Promise<LeaveActor> {
  const rows = await db
    .select({ staffId: staff.staffId })
    .from(staff)
    .where(eq(staff.userId, session.userId))
    .limit(1);
  return {
    userId: session.userId,
    staffId: rows[0]?.staffId ?? null,
    isSuper: session.isSuper,
    canApprove: hasPermission(session, "student.leave.approve"),
    canPrincipal: hasPermission(session, "student.leave.approve_principal"),
    canCancelAny: hasPermission(session, "student.leave.cancel"),
    canViewAll: hasPermission(session, STUDENT_LEAVE_VIEW_ALL),
  };
}
