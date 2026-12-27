/** Who is away from class on a day, as far as the ERP knows: approved leave and hospital duty. */
import { and, eq, gte, inArray, lte } from "drizzle-orm";

import { db, type Tx } from "@/db";
import { clinicalPosting, clinicalRotation, leaveType, studentLeaveRequest } from "@/db/schema";
import type { LeaveMark } from "@/lib/attendance-day-rules";
import { matchLeaveStatusFromLeaveType } from "@/lib/attendance-rules";
import { OCCUPYING_POSTING_STATUSES } from "@/lib/clinical-training-rules";

type Exec = typeof db | Tx;

export type LeaveSpan = { enrollmentId: number; leaveId: number; from: string; to: string; mark: LeaveMark };

/** Approved leaves touching these days. The reason stays with the office. */
export async function listApprovedLeaves(
  enrollmentIds: readonly number[],
  from: string,
  to: string,
  exec: Exec = db,
): Promise<LeaveSpan[]> {
  if (enrollmentIds.length === 0) return [];
  const rows = await exec
    .select({
      enrollmentId: studentLeaveRequest.enrollmentId,
      leaveId: studentLeaveRequest.leaveId,
      from: studentLeaveRequest.fromDate,
      to: studentLeaveRequest.toDate,
      type: leaveType.name,
      typeText: studentLeaveRequest.leaveType,
    })
    .from(studentLeaveRequest)
    .leftJoin(leaveType, eq(studentLeaveRequest.leaveTypeId, leaveType.leaveTypeId))
    .where(
      and(
        inArray(studentLeaveRequest.enrollmentId, [...enrollmentIds]),
        eq(studentLeaveRequest.status, "approved"),
        lte(studentLeaveRequest.fromDate, to),
        gte(studentLeaveRequest.toDate, from),
      ),
    );
  return rows.map(({ type, typeText, ...x }) => ({ ...x, mark: matchLeaveStatusFromLeaveType(type ?? typeText) }));
}

/** Approved leave of each student on one day; the one that lasts longest. */
export async function leavesOn(enrollmentIds: readonly number[], date: string, exec: Exec = db): Promise<Map<number, LeaveSpan>> {
  const out = new Map<number, LeaveSpan>();
  for (const x of await listApprovedLeaves(enrollmentIds, date, date, exec)) {
    const known = out.get(x.enrollmentId);
    if (!known || known.to < x.to) out.set(x.enrollmentId, x);
  }
  return out;
}

export type DutySpan = { enrollmentId: number; from: string; to: string };

/** Hospital duty touching these days. A student's own dates count before those of the rotation. */
export async function listHospitalDuty(
  enrollmentIds: readonly number[],
  from: string,
  to: string,
  exec: Exec = db,
): Promise<DutySpan[]> {
  if (enrollmentIds.length === 0) return [];
  const rows = await exec
    .select({
      enrollmentId: clinicalPosting.enrollmentId,
      ownStart: clinicalPosting.startDate,
      ownEnd: clinicalPosting.endDate,
      startDate: clinicalRotation.startDate,
      endDate: clinicalRotation.endDate,
    })
    .from(clinicalPosting)
    .innerJoin(clinicalRotation, eq(clinicalPosting.rotationId, clinicalRotation.rotationId))
    .where(
      and(
        inArray(clinicalPosting.enrollmentId, [...enrollmentIds]),
        eq(clinicalRotation.status, "active"),
        inArray(clinicalPosting.status, [...OCCUPYING_POSTING_STATUSES]),
      ),
    );
  return rows
    .map((x) => ({ enrollmentId: x.enrollmentId, from: x.ownStart ?? x.startDate, to: x.ownEnd ?? x.endDate }))
    .filter((x) => x.from <= to && x.to >= from);
}
