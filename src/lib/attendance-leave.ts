/** Leave decided after attendance was saved: Absent becomes Leave, and back when the leave is cancelled. */
import { and, eq, gte, lte } from "drizzle-orm";

import type { Tx } from "@/db";
import { attendanceRecord, attendanceSession, courseOffering, enrollment } from "@/db/schema";
import { recomputeAttendanceSummaryForOffering } from "@/lib/attendance";
import { listApprovedLeaves, listHospitalDuty } from "@/lib/attendance-away";
import { markAfterLeave, markOf } from "@/lib/attendance-day-rules";
import { hospitalDutyCode, matchLeaveStatusFromLeaveType } from "@/lib/attendance-rules";
import { recordAudit } from "@/lib/audit";
import { syncStudentHoursForOfferingAttendance } from "@/lib/hours";
import { getMaster } from "@/lib/masters";

/** Call it in the transaction that approved or cancelled the leave, after that change. Returns how many classes changed. */
export async function updateMarksForLeave(
  p: {
    enrollmentId: number;
    studentName: string;
    from: string;
    to: string;
    leaveTypeName: string | null;
    approved: boolean;
    actorUserId: number;
  },
  tx: Tx,
): Promise<number> {
  // The same lock as saving attendance, so a class saved at this moment is not missed.
  const [own] = await tx
    .select({ batchId: enrollment.batchId, ayId: enrollment.ayId })
    .from(enrollment)
    .where(eq(enrollment.enrollmentId, p.enrollmentId))
    .limit(1);
  if (!own) return 0;
  await tx
    .select({ id: courseOffering.offeringId })
    .from(courseOffering)
    .where(and(eq(courseOffering.batchId, own.batchId), eq(courseOffering.ayId, own.ayId)))
    .orderBy(courseOffering.offeringId)
    .for("update");
  const rows = await tx
    .select({
      recordId: attendanceRecord.recordId,
      sessionId: attendanceRecord.sessionId,
      status: attendanceRecord.status,
      statusId: attendanceRecord.statusId,
      offeringId: attendanceSession.offeringId,
      date: attendanceSession.sessionDate,
    })
    .from(attendanceRecord)
    .innerJoin(attendanceSession, eq(attendanceRecord.sessionId, attendanceSession.sessionId))
    .where(
      and(
        eq(attendanceRecord.enrollmentId, p.enrollmentId),
        eq(attendanceSession.isActive, 1),
        gte(attendanceSession.sessionDate, p.from),
        lte(attendanceSession.sessionDate, p.to),
      ),
    )
    .for("update");
  if (rows.length === 0) return 0;

  const [statuses, leaves, duty] = await Promise.all([
    getMaster("attendance_status", { includeInactive: true }),
    listApprovedLeaves([p.enrollmentId], p.from, p.to, tx),
    listHospitalDuty([p.enrollmentId], p.from, p.to, tx),
  ]);
  const byId = new Map(statuses.map((s) => [s.valueId, s]));
  const byCode = new Map(statuses.map((s) => [s.code.toLowerCase(), s]));
  const leave = matchLeaveStatusFromLeaveType(p.leaveTypeName);
  const hospital = hospitalDutyCode(statuses);
  const on = <T extends { from: string; to: string }>(list: T[], date: string) => list.find((x) => x.from <= date && date <= x.to);

  const offerings = new Set<number>();
  let changed = 0;
  for (const x of rows) {
    const known = (x.statusId !== null ? byId.get(x.statusId) : undefined) ?? byCode.get(x.status.toLowerCase());
    const next = markAfterLeave({
      mark: markOf(known?.code ?? x.status, known?.extra),
      leave,
      approved: p.approved,
      other: p.approved ? null : (on(leaves, x.date)?.mark ?? (on(duty, x.date) ? hospital : null)),
    });
    if (!next) continue;
    await tx
      .update(attendanceRecord)
      .set({ status: next, statusId: byCode.get(next)?.valueId ?? null, updatedBy: p.actorUserId })
      .where(eq(attendanceRecord.recordId, x.recordId));
    await recordAudit(
      {
        userId: p.actorUserId,
        action: "attendance.records.leave",
        entityName: "attendance_session",
        entityId: x.sessionId,
        oldValue: { enrollmentId: p.enrollmentId, status: x.status },
        newValue: {
          enrollmentId: p.enrollmentId,
          status: next,
          reason: `Leave of ${p.studentName} ${p.approved ? "approved" : "cancelled"}`,
        },
      },
      tx,
    );
    offerings.add(x.offeringId);
    changed += 1;
  }
  for (const offeringId of offerings) {
    await recomputeAttendanceSummaryForOffering(offeringId, [p.enrollmentId], tx);
    await syncStudentHoursForOfferingAttendance({ offeringId, enrollmentIds: [p.enrollmentId], actorUserId: p.actorUserId }, tx);
  }
  return changed;
}
