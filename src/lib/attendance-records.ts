/**
 * Attendance records: every class of one student with who changed a mark, changing one mark
 * with a reason, and the years a batch or student has. Rules: `attendance-records-rules.ts`.
 */
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";

import { db, withTransaction, type Tx } from "@/db";
import {
  academicYear,
  attendanceRecord,
  attendanceSession,
  auditLog,
  batch,
  course,
  courseOffering,
  curriculumCourse,
  enrollment,
  staff,
  userAccount,
} from "@/db/schema";
import { ASK_TO_CHANGE, CORRECTION_OVER, getAttendanceConfig, recomputeAttendanceSummaryForOffering } from "@/lib/attendance";
import { leavesOn, listApprovedLeaves, listHospitalDuty } from "@/lib/attendance-away";
import { indiaTime, ONE_MARK_CHANGED } from "@/lib/attendance-day";
import { markOf, type LeaveMark, type Mark } from "@/lib/attendance-day-rules";
import { AFRESH, markChanges, marksToChoose, type MarkChange, type MarkStatus, type MarkStep } from "@/lib/attendance-records-rules";
import { isCorrectionOver, type AttendanceEntryInput } from "@/lib/attendance-rules";
import { recordAudit } from "@/lib/audit";
import type { SessionUser } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { STUDIED } from "@/lib/batch-states";
import { syncStudentHoursForOfferingAttendance } from "@/lib/hours";
import { getSetting } from "@/lib/settings";
import { ATTENDANCE_TAKE_ANY, canTakeAttendanceFor, getLockedEditScope, getTeachingScope, scopeIncludes } from "@/lib/teaching-access";

export const RECORDS_PATH = "/attendance/records";

type Actor = Pick<SessionUser, "userId" | "isSuper" | "permissions">;

// ---- Years ---------------------------------------------------------------------------

/** The years this batch has finished, latest first. */
export async function listEarlierYears(batchId: number): Promise<Array<{ ayId: number; label: string }>> {
  return db
    .selectDistinct({ ayId: academicYear.ayId, label: academicYear.label, start: academicYear.startDate })
    .from(enrollment)
    .innerJoin(academicYear, eq(enrollment.ayId, academicYear.ayId))
    .where(and(eq(enrollment.batchId, batchId), inArray(enrollment.status, ["promoted", "detained"])))
    .orderBy(desc(academicYear.startDate));
}

/** Of these batches, the first with students now; a page doesn't open on an empty batch. */
export async function firstWithStudents(batchIds: readonly number[]): Promise<number | null> {
  if (batchIds.length === 0) return null;
  const rows = await db
    .selectDistinct({ batchId: enrollment.batchId })
    .from(enrollment)
    .where(and(inArray(enrollment.batchId, [...batchIds]), eq(enrollment.status, "active")));
  const has = new Set(rows.map((x) => x.batchId));
  return batchIds.find((id) => has.has(id)) ?? null;
}

/** Every year of a student, latest first. */
export async function listStudentYears(studentId: number) {
  return db
    .select({ enrollmentId: enrollment.enrollmentId, batchId: enrollment.batchId, label: academicYear.label, batchName: batch.name })
    .from(enrollment)
    .innerJoin(academicYear, eq(enrollment.ayId, academicYear.ayId))
    .innerJoin(batch, eq(enrollment.batchId, batch.batchId))
    .where(and(eq(enrollment.studentId, studentId), inArray(enrollment.status, [...STUDIED])))
    .orderBy(desc(academicYear.startDate), desc(enrollment.enrollmentId));
}

// ---- Every class of a student --------------------------------------------------------

async function loadStatuses(): Promise<MarkStatus[]> {
  const { statuses } = await getAttendanceConfig();
  return statuses.map((x) => ({ code: x.code, label: x.label, mark: markOf(x.code, x.extra), isActive: x.isActive }));
}

type SavedMark = {
  status: string;
  statusId: number | null;
  sessionType: string | null;
  sessionTypeId: number | null;
  durationHours: string | null;
};

/** Reads a saved mark and the kind and length of its class, as every percentage counts them. */
export function entryReader(config: Awaited<ReturnType<typeof getAttendanceConfig>>) {
  const byId = new Map(config.statuses.map((s) => [s.valueId, s]));
  const byCode = new Map(config.statuses.map((s) => [s.code.toLowerCase(), s]));
  const types = new Map(config.sessionTypes.map((s) => [s.valueId, s]));
  const typesByCode = new Map(config.sessionTypes.map((s) => [s.code.toLowerCase(), s]));
  return (x: SavedMark) => {
    const known = (x.statusId !== null ? byId.get(x.statusId) : undefined) ?? byCode.get(x.status.toLowerCase());
    const type = (x.sessionTypeId !== null ? types.get(x.sessionTypeId) : undefined) ?? typesByCode.get((x.sessionType ?? "").toLowerCase());
    const code = known?.code ?? x.status;
    return {
      code,
      label: known?.label ?? x.status,
      mark: markOf(code, known?.extra),
      durationHours: Number(x.durationHours) || 1,
      sessionTypeCode: type?.code ?? x.sessionType ?? "theory",
      sessionTypeExtra: type?.extra ?? null,
      statusCode: code,
      statusExtra: known?.extra ?? null,
    };
  };
}

export type StudentClass = AttendanceEntryInput & {
  recordId: number;
  sessionId: number;
  slotId: number | null;
  date: string;
  startTime: string | null;
  endTime: string | null;
  title: string;
  /** Who took the attendance. */
  teacher: string | null;
  code: string;
  label: string;
  mark: Mark;
  remark: string | null;
  isLocked: number;
  /** When it was first saved, in milliseconds. */
  savedAt: number;
};

/** All classes of one year of a student that count, latest first. */
export async function listStudentClasses(enrollmentId: number): Promise<StudentClass[]> {
  const [config, rows] = await Promise.all([
    getAttendanceConfig(),
    db
      .select({
        recordId: attendanceRecord.recordId,
        sessionId: attendanceSession.sessionId,
        offeringId: attendanceSession.offeringId,
        slotId: attendanceSession.slotId,
        date: attendanceSession.sessionDate,
        startTime: attendanceSession.startTime,
        endTime: attendanceSession.endTime,
        durationHours: attendanceSession.durationHours,
        sessionType: attendanceSession.sessionType,
        sessionTypeId: attendanceSession.sessionTypeId,
        isLocked: attendanceSession.isLocked,
        savedAt: sql<number>`unix_timestamp(${attendanceSession.createdAt})`,
        title: course.title,
        teacher: staff.name,
        status: attendanceRecord.status,
        statusId: attendanceRecord.statusId,
        remark: attendanceRecord.remark,
      })
      .from(attendanceRecord)
      .innerJoin(attendanceSession, eq(attendanceRecord.sessionId, attendanceSession.sessionId))
      .innerJoin(courseOffering, eq(attendanceSession.offeringId, courseOffering.offeringId))
      .innerJoin(curriculumCourse, eq(courseOffering.ccId, curriculumCourse.ccId))
      .innerJoin(course, eq(curriculumCourse.courseId, course.courseId))
      .leftJoin(staff, eq(attendanceSession.takenBy, staff.staffId))
      .where(and(eq(attendanceRecord.enrollmentId, enrollmentId), eq(attendanceSession.isActive, 1)))
      .orderBy(desc(attendanceSession.sessionDate), desc(attendanceSession.startTime), desc(attendanceRecord.recordId)),
  ]);
  const read = entryReader(config);
  return rows.map(({ status, statusId, sessionType, sessionTypeId, durationHours, savedAt, ...x }) => ({
    ...x,
    savedAt: Number(savedAt) * 1000,
    ...read({ status, statusId, sessionType, sessionTypeId, durationHours }),
  }));
}

/** What was changed in these classes for this student: who, when, why and what it was before. */
export async function listMarkChanges(
  enrollmentId: number,
  sessionIds: readonly number[],
): Promise<Map<number, Array<MarkChange & { wasLabel: string }>>> {
  if (sessionIds.length === 0) return new Map();
  const [rows, statuses] = await Promise.all([
    db
      .select({
        entityId: auditLog.entityId,
        action: auditLog.action,
        // A whole class is logged with all its students; only a class saved again is needed.
        oldValue: auditLog.oldValue,
        newValue: sql<unknown>`if(${auditLog.oldValue} is null, null, ${auditLog.newValue})`,
        at: sql<number>`unix_timestamp(${auditLog.occurredAt})`,
        name: staff.name,
        username: userAccount.username,
      })
      .from(auditLog)
      .leftJoin(userAccount, eq(auditLog.userId, userAccount.userId))
      .leftJoin(staff, eq(staff.userId, auditLog.userId))
      .where(
        and(
          eq(auditLog.entityName, "attendance_session"),
          inArray(auditLog.entityId, sessionIds.map(String)),
          inArray(auditLog.action, [
            ...AFRESH,
            "attendance.records.save",
            "attendance.session.edit_locked",
            "attendance.records.leave",
            ONE_MARK_CHANGED,
          ]),
        ),
      )
      .orderBy(asc(auditLog.logId)),
    loadStatuses(),
  ]);
  const read = (v: unknown) => (typeof v === "string" ? (JSON.parse(v) as unknown) : v);
  const steps = rows.map(
    (x): MarkStep => ({
      sessionId: Number(x.entityId),
      action: x.action,
      oldValue: read(x.oldValue),
      newValue: read(x.newValue),
      by: x.name ?? x.username ?? "The ERP",
      date: indiaTime(x.at).date,
    }),
  );
  const label = new Map(statuses.map((s) => [s.code.toLowerCase(), s.label]));
  return new Map(
    [...markChanges(steps, enrollmentId)].map(([id, list]) => [
      id,
      list.map((x) => ({ ...x, wasLabel: label.get(x.was.toLowerCase()) ?? x.was })),
    ]),
  );
}

// ---- Changing one mark ---------------------------------------------------------------

type ClassToChange = Pick<StudentClass, "sessionId" | "offeringId" | "slotId" | "date" | "isLocked" | "savedAt">;

const NOT_YOURS = "You can change only classes you teach, or those of a batch you coordinate.";

/**
 * Why each class can't be changed by this person; null: it can. The Principal, Vice-Principal
 * and the batch's coordinator at any time, a teacher their own class while there is time.
 */
async function changeProblems(actor: Actor, classes: readonly ClassToChange[]): Promise<Map<number, string | null>> {
  if (!hasPermission(actor, "attendance.session.take")) return new Map(classes.map((x) => [x.sessionId, NOT_YOURS]));
  const [corrects, takes, correctHours] = await Promise.all([
    getLockedEditScope(actor),
    getTeachingScope(actor, ATTENDANCE_TAKE_ANY),
    getSetting<number>("attendance.lock_after_hours", 24),
  ]);
  const out = new Map<number, string | null>();
  for (const x of classes) {
    if (scopeIncludes(corrects, x.offeringId)) {
      out.set(x.sessionId, null);
      continue;
    }
    const over = isCorrectionOver({ isLocked: x.isLocked, savedAt: x.savedAt, correctHours });
    const own =
      scopeIncludes(takes, x.offeringId) ||
      // As the teacher of that hour or a substitute; asked only where it matters.
      (!over && takes.staffId !== null && x.slotId !== null
        ? await canTakeAttendanceFor(actor, { offeringId: x.offeringId, slotId: x.slotId, sessionDate: x.date })
        : false);
    out.set(x.sessionId, over ? `${CORRECTION_OVER} ${ASK_TO_CHANGE}` : own ? null : NOT_YOURS);
  }
  return out;
}

/** For each class what its mark may be changed to; empty where this person can't change it. */
export async function listMarkChoices(
  actor: Actor,
  enrollmentId: number,
  classes: readonly StudentClass[],
): Promise<Map<number, Array<{ code: string; label: string }>>> {
  if (classes.length === 0) return new Map();
  const dates = classes.map((x) => x.date).sort();
  const [problems, leaves, duty, statuses] = await Promise.all([
    changeProblems(actor, classes),
    listApprovedLeaves([enrollmentId], dates[0], dates[dates.length - 1]),
    listHospitalDuty([enrollmentId], dates[0], dates[dates.length - 1]),
    loadStatuses(),
  ]);
  return new Map(
    classes.map((x) => {
      if (problems.get(x.sessionId) !== null) return [x.sessionId, []];
      const own = leaves.filter((l) => l.from <= x.date && x.date <= l.to);
      const leave: LeaveMark | null = own.reduce<(typeof own)[number] | null>((a, b) => (a && a.to >= b.to ? a : b), null)?.mark ?? null;
      const onHospitalDuty = duty.some((d) => d.from <= x.date && x.date <= d.to);
      return [x.sessionId, marksToChoose(statuses, x.code, leave, onHospitalDuty).map(({ code, label }) => ({ code, label }))];
    }),
  );
}

export type MarkChanged = { enrollmentId: number; title: string; date: string; startTime: string | null; label: string };

class Refused extends Error {}

/** Changes one student's mark in one saved class, with a reason. Nothing else of the class changes. */
export async function changeOneMark(p: {
  actor: Actor;
  recordId: number;
  /** The mark on the page when it was opened. */
  was: string;
  to: string;
  reason: string;
}): Promise<{ ok: true; changed: MarkChanged } | { ok: false; error: string }> {
  const reason = p.reason.trim();
  if (reason.length < 3) return { ok: false, error: "Write the reason." };
  if (reason.length > 500) return { ok: false, error: "The reason is too long." };

  const load = async (exec: typeof db | Tx) => {
    const [row] = await exec
      .select({
        sessionId: attendanceSession.sessionId,
        offeringId: attendanceSession.offeringId,
        slotId: attendanceSession.slotId,
        date: attendanceSession.sessionDate,
        startTime: attendanceSession.startTime,
        isLocked: attendanceSession.isLocked,
        savedAt: sql<number>`unix_timestamp(${attendanceSession.createdAt}) * 1000`,
        enrollmentId: attendanceRecord.enrollmentId,
        status: attendanceRecord.status,
        statusId: attendanceRecord.statusId,
        remark: attendanceRecord.remark,
        title: course.title,
      })
      .from(attendanceRecord)
      .innerJoin(attendanceSession, eq(attendanceRecord.sessionId, attendanceSession.sessionId))
      .innerJoin(courseOffering, eq(attendanceSession.offeringId, courseOffering.offeringId))
      .innerJoin(curriculumCourse, eq(courseOffering.ccId, curriculumCourse.ccId))
      .innerJoin(course, eq(curriculumCourse.courseId, course.courseId))
      .where(and(eq(attendanceRecord.recordId, p.recordId), eq(attendanceSession.isActive, 1)));
    return row ? { ...row, savedAt: Number(row.savedAt) } : null;
  };

  const before = await load(db);
  if (!before) return { ok: false, error: "The attendance of this class was removed." };
  const problem = (await changeProblems(p.actor, [before])).get(before.sessionId);
  if (problem) return { ok: false, error: problem };

  try {
    const changed = await withTransaction(async (tx) => {
      // The same lock as saving the whole class or approving leave.
      await tx
        .select({ id: courseOffering.offeringId })
        .from(courseOffering)
        .where(eq(courseOffering.offeringId, before.offeringId))
        .for("update");
      await tx
        .select({ id: attendanceRecord.recordId })
        .from(attendanceRecord)
        .where(eq(attendanceRecord.recordId, p.recordId))
        .for("update");
      const [now, { statuses: masters }] = await Promise.all([load(tx), getAttendanceConfig()]);
      if (!now) throw new Refused("The attendance of this class was removed.");
      const known = masters.find((s) => s.valueId === now.statusId) ?? masters.find((s) => s.code.toLowerCase() === now.status.toLowerCase());
      const current = known?.code ?? now.status;
      if (current !== p.was) throw new Refused("Somebody else changed this class meanwhile. Open the page again.");

      const leave = (await leavesOn([now.enrollmentId], now.date, tx)).get(now.enrollmentId)?.mark ?? null;
      const onHospitalDuty = (await listHospitalDuty([now.enrollmentId], now.date, now.date, tx)).length > 0;
      const next = marksToChoose(await loadStatuses(), current, leave, onHospitalDuty).find((x) => x.code === p.to);
      if (!next) throw new Refused("Choose another mark.");

      await tx
        .update(attendanceRecord)
        .set({
          status: next.code,
          statusId: masters.find((s) => s.code === next.code)?.valueId ?? null,
          // It spoke of the old mark; the log keeps it.
          remark: null,
          updatedBy: p.actor.userId,
        })
        .where(eq(attendanceRecord.recordId, p.recordId));
      await recordAudit(
        {
          userId: p.actor.userId,
          action: ONE_MARK_CHANGED,
          entityName: "attendance_session",
          entityId: now.sessionId,
          oldValue: { enrollmentId: now.enrollmentId, status: current, remark: now.remark },
          newValue: { enrollmentId: now.enrollmentId, status: next.code, reason },
        },
        tx,
      );
      await recomputeAttendanceSummaryForOffering(now.offeringId, [now.enrollmentId], tx);
      await syncStudentHoursForOfferingAttendance(
        { offeringId: now.offeringId, enrollmentIds: [now.enrollmentId], actorUserId: p.actor.userId },
        tx,
      );
      return { enrollmentId: now.enrollmentId, title: now.title, date: now.date, startTime: now.startTime, label: next.label };
    });
    return { ok: true, changed };
  } catch (err) {
    if (err instanceof Refused) return { ok: false, error: err.message };
    console.error("mark not changed", err);
    return { ok: false, error: "The mark could not be changed. Try again." };
  }
}
