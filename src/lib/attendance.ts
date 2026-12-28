import { createHash } from "node:crypto";

import {
  and,
  asc,
  desc,
  eq,
  inArray,
  sql,
} from "drizzle-orm";

import { db, withTransaction } from "@/db";
import type { Db, Tx } from "@/db";

type DbExecutor = Db | Tx;
import {
  academicYear,
  attendanceRecord,
  attendanceSession,
  attendanceSummary,
  batch,
  course,
  courseOffering,
  curriculumCourse,
  enrollment,
  guardian,
  masterValue,
  programme,
  section,
  staff,
  student,
  timetableSlot,
  userAccount,
} from "@/db/schema";
import { getOfferingEnrollments } from "@/lib/academics";
import { leavesOn, listHospitalDuty } from "@/lib/attendance-away";
import { markOf, sameTimeClass, startingMark, type LeaveMark } from "@/lib/attendance-day-rules";
import {
  computeAttendanceStats,
  computeDurationHours,
  evaluateEnrollmentEligibility,
  evaluateOfferingEligibility,
  hospitalDutyCode,
  isCorrectionOver,
  roundAttendancePct,
  roundHours,
  withHospitalRule,
  type AttendanceEntryInput,
  type AttendanceStatsBucket,
} from "@/lib/attendance-rules";
import { recordAudit } from "@/lib/audit";
import { isOpenBatch } from "@/lib/batch-rules";
import { getBatchStates, markPassedOut, reportStatuses, STUDIED } from "@/lib/batch-states";
import { whyNoClasses } from "@/lib/days-off";
import { suspendedOn } from "@/lib/discipline-effects";
import { env } from "@/lib/env";
import { syncStudentHoursForOfferingAttendance } from "@/lib/hours";
import {
  DEFAULT_LOW_AFTER,
  judgedSubject,
  LOW_AFTER_SETTING,
  studentStanding,
  type SubjectAttendance,
  type WeakSubject,
} from "@/lib/low-attendance-rules";
import { getMaster, type MasterValueDTO } from "@/lib/masters";
import { rollNoShown } from "@/lib/roll-no";
import { getSetting } from "@/lib/settings";
import { getStudentEnrollmentForUser } from "@/lib/student-leave";

export type AttendanceMode = "manual" | "sheet" | "biometric";

export type AttendanceConfigDTO = {
  minTheoryPct: number;
  minPracticalPct: number;
  lockAfterHours: number;
  countLeaveAsPresent: boolean;
  /** So many classes of a kind before a subject can be called low. */
  lowAfterClasses: number;
  sessionTypes: MasterValueDTO[];
  /** With the college's rule for classes missed for hospital duty. */
  statuses: MasterValueDTO[];
};

export function todayIsoInCollegeTz(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: env.APP_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function nowMysqlDateTime(): string {
  return new Date().toISOString().slice(0, 19).replace("T", " ");
}

export async function getAttendanceConfig(): Promise<AttendanceConfigDTO> {
  const [
    minTheoryRaw,
    minPracticalRaw,
    lockAfterRaw,
    countLeaveRaw,
    countHospital,
    lowAfterRaw,
    sessionTypes,
    statuses,
  ] = await Promise.all([
    getSetting<number>("attendance.min_percentage_theory", 80),
    getSetting<number>("attendance.min_percentage_practical", 80),
    getSetting<number>("attendance.lock_after_hours", 24),
    getSetting<boolean>("attendance.count_leave_as_present", false),
    getSetting<boolean>("attendance.count_hospital_duty", false),
    getSetting<number>(LOW_AFTER_SETTING, DEFAULT_LOW_AFTER),
    getMaster("attendance_session_type", { includeInactive: true }),
    getMaster("attendance_status", { includeInactive: true }),
  ]);

  return {
    minTheoryPct: Number.isFinite(Number(minTheoryRaw)) ? Number(minTheoryRaw) : 80,
    minPracticalPct: Number.isFinite(Number(minPracticalRaw))
      ? Number(minPracticalRaw)
      : 80,
    lockAfterHours: Number.isFinite(Number(lockAfterRaw)) ? Number(lockAfterRaw) : 24,
    countLeaveAsPresent: Boolean(countLeaveRaw),
    lowAfterClasses: Number.isInteger(Number(lowAfterRaw)) && Number(lowAfterRaw) >= 1 ? Number(lowAfterRaw) : DEFAULT_LOW_AFTER,
    sessionTypes,
    statuses: withHospitalRule(statuses, countHospital === true),
  };
}

function resolveStatusMaster(
  statuses: MasterValueDTO[],
  statusCode: string,
): MasterValueDTO | null {
  const normalized = statusCode.trim().toLowerCase();
  return (
    statuses.find((s) => s.code.toLowerCase() === normalized) ?? null
  );
}

function resolveSessionTypeMaster(
  sessionTypes: MasterValueDTO[],
  codeOrLabel?: string | null,
  explicitId?: number | null,
): MasterValueDTO | null {
  if (explicitId != null) {
    const byId = sessionTypes.find((t) => t.valueId === explicitId);
    if (byId) return byId;
  }
  const normalized = (codeOrLabel ?? "").trim().toLowerCase();
  if (normalized) {
    const exact =
      sessionTypes.find((t) => t.code.toLowerCase() === normalized) ??
      sessionTypes.find((t) => t.label.toLowerCase() === normalized);
    if (exact) return exact;
    if (normalized.includes("prac") || normalized.includes("lab")) {
      return sessionTypes.find((t) => t.code.toLowerCase() === "practical") ?? null;
    }
    if (normalized.includes("clin") || normalized.includes("ward")) {
      return (
        sessionTypes.find((t) => t.code.toLowerCase() === "clinical") ??
        sessionTypes.find((t) => t.code.toLowerCase() === "practical") ??
        null
      );
    }
  }
  return sessionTypes.find((t) => t.code.toLowerCase() === "theory") ?? sessionTypes[0] ?? null;
}

export type CreateAttendanceSessionInput = {
  slotId?: number | null;
  offeringId?: number | null;
  sectionId?: number | null;
  sessionDate: string;
  startTime?: string | null;
  endTime?: string | null;
  durationHours?: number | null;
  takenByStaffId?: number | null;
  sessionTypeCode?: string | null;
  sessionTypeId?: number | null;
  attendanceMode?: AttendanceMode;
  remarks?: string | null;
  isLocked?: boolean;
  reuseIfExists?: boolean;
  actorUserId?: number | null;
  /** May mark a class again whose attendance was removed after the time for corrections. */
  canEditLocked?: boolean;
};

export const REMOVED_AND_OVER =
  "The attendance of this class was removed, and the time to correct it is over. Ask the batch coordinator, the Principal or the Vice-Principal to mark it.";

/**
 * When the attendance of this class was first saved, if it was removed since (in milliseconds); null:
 * never saved before. Marking it again doesn't start the time for corrections again. Looks at what
 * was removed for the same subject, day and hour, also when it is marked as an extra class now.
 */
export async function removedClassSavedAt(
  t: {
    slotId: number | null;
    offeringId: number;
    sectionId: number | null;
    sessionDate: string;
    startTime: string | null;
    endTime: string | null;
  },
  exec: DbExecutor = db,
): Promise<number | null> {
  const removed = await exec
    .select({
      slotId: attendanceSession.slotId,
      sectionId: attendanceSession.sectionId,
      startTime: attendanceSession.startTime,
      endTime: attendanceSession.endTime,
      at: sql<number>`unix_timestamp(${attendanceSession.createdAt})`,
    })
    .from(attendanceSession)
    .where(
      and(
        eq(attendanceSession.offeringId, t.offeringId),
        eq(attendanceSession.sessionDate, t.sessionDate),
        eq(attendanceSession.isActive, 0),
      ),
    );
  if (removed.length === 0) return null;
  let timed: Pick<typeof t, "sectionId" | "startTime" | "endTime"> = t;
  if (t.slotId !== null) {
    const [slot] = await exec
      .select({ sectionId: timetableSlot.sectionId, startTime: timetableSlot.startTime, endTime: timetableSlot.endTime })
      .from(timetableSlot)
      .where(eq(timetableSlot.slotId, t.slotId))
      .limit(1);
    if (slot) timed = slot;
  }
  const own = removed.filter((x) => (t.slotId !== null && x.slotId === t.slotId) || sameTimeClass(timed, [x]) !== null);
  return own.length > 0 ? Math.min(...own.map((x) => Number(x.at))) * 1000 : null;
}

/**
 * Service function for C8, C17 (biometric), and C18 (attendance sheet OCR):
 * creates a class attendance session (timetable-backed or ad-hoc) and records an audit entry.
 */
export async function createAttendanceSession(
  input: CreateAttendanceSessionInput,
  txOrDb?: Tx,
): Promise<{ sessionId: number; created: boolean }> {
  const runner = async (exec: Tx) => {
    const config = await getAttendanceConfig();
    let offeringId = input.offeringId ?? null;
    let sectionId = input.sectionId !== undefined ? input.sectionId : null;
    let startTime = input.startTime ?? null;
    let endTime = input.endTime ?? null;
    let takenBy = input.takenByStaffId ?? null;
    let slotTypeLabel: string | null = null;

    /** The first save of this class counts; after the time for corrections not everybody may mark it again. */
    const firstSavedAt = async () => {
      const at = await removedClassSavedAt(
        { slotId: input.slotId ?? null, offeringId: offeringId!, sectionId, sessionDate: input.sessionDate, startTime, endTime },
        exec,
      );
      if (at !== null && !input.canEditLocked && isCorrectionOver({ isLocked: false, savedAt: at, correctHours: config.lockAfterHours })) {
        throw new SaveRefused(REMOVED_AND_OVER);
      }
      return at === null ? sql`CURRENT_TIMESTAMP` : sql`from_unixtime(${Math.round(at / 1000)})`;
    };

    if (input.slotId != null) {
      const existingSlotRows = await exec
        .select({
          sessionId: attendanceSession.sessionId,
          isActive: attendanceSession.isActive,
        })
        .from(attendanceSession)
        .where(
          and(
            eq(attendanceSession.slotId, input.slotId),
            eq(attendanceSession.sessionDate, input.sessionDate),
          ),
        )
        .limit(1);

      const slotRows = await exec
        .select({
          offeringId: timetableSlot.offeringId,
          sectionId: timetableSlot.sectionId,
          startTime: timetableSlot.startTime,
          endTime: timetableSlot.endTime,
          staffId: timetableSlot.staffId,
          slotType: timetableSlot.slotType,
          slotTypeCode: masterValue.code,
          slotTypeLabel: masterValue.label,
        })
        .from(timetableSlot)
        .leftJoin(masterValue, eq(timetableSlot.slotTypeId, masterValue.valueId))
        .where(eq(timetableSlot.slotId, input.slotId))
        .limit(1);

      if (slotRows.length === 0) {
        throw new Error(`Timetable slot #${input.slotId} not found.`);
      }
      const slot = slotRows[0];
      offeringId = offeringId ?? slot.offeringId;
      if (input.sectionId === undefined) {
        sectionId = slot.sectionId;
      }
      startTime = startTime ?? slot.startTime;
      endTime = endTime ?? slot.endTime;
      takenBy = takenBy ?? slot.staffId;
      slotTypeLabel = slot.slotTypeCode ?? slot.slotTypeLabel ?? slot.slotType ?? null;

      if (existingSlotRows.length > 0) {
        const existing = existingSlotRows[0];
        if (existing.isActive === 1) {
          if (input.reuseIfExists === false) {
            throw new Error(
              `Attendance session already exists for slot #${input.slotId} on ${input.sessionDate}.`,
            );
          }
          return { sessionId: existing.sessionId, created: false };
        }

        const resolvedType = resolveSessionTypeMaster(
          config.sessionTypes,
          input.sessionTypeCode ?? slotTypeLabel,
          input.sessionTypeId,
        );
        const duration =
          input.durationHours != null && input.durationHours > 0
            ? roundHours(input.durationHours)
            : computeDurationHours(startTime, endTime, 1);

        await exec
          .update(attendanceSession)
          .set({
            offeringId: offeringId!,
            sectionId,
            startTime,
            endTime,
            durationHours: duration.toFixed(2),
            takenBy,
            sessionType: resolvedType?.code ?? input.sessionTypeCode ?? "theory",
            sessionTypeId: resolvedType?.valueId ?? input.sessionTypeId ?? null,
            attendanceMode: input.attendanceMode ?? "manual",
            remarks: input.remarks ?? null,
            isActive: 1,
            createdAt: await firstSavedAt(),
            createdBy: input.actorUserId ?? null,
            isLocked: input.isLocked ? 1 : 0,
            lockedAt: input.isLocked ? nowMysqlDateTime() : null,
            lockedBy: input.isLocked ? (input.actorUserId ?? null) : null,
          })
          .where(eq(attendanceSession.sessionId, existing.sessionId));

        await recordAudit(
          {
            userId: input.actorUserId ?? null,
            action: "attendance.session.reactivate",
            entityName: "attendance_session",
            entityId: existing.sessionId,
            newValue: {
              slotId: input.slotId,
              offeringId,
              sectionId,
              sessionDate: input.sessionDate,
              durationHours: duration,
              attendanceMode: input.attendanceMode ?? "manual",
            },
          },
          exec,
        );
        return { sessionId: existing.sessionId, created: true };
      }
    }

    if (!offeringId) {
      throw new Error("offeringId is required when creating an attendance session.");
    }

    const resolvedType = resolveSessionTypeMaster(
      config.sessionTypes,
      input.sessionTypeCode ?? slotTypeLabel,
      input.sessionTypeId,
    );
    const duration =
      input.durationHours != null && input.durationHours > 0
        ? roundHours(input.durationHours)
        : computeDurationHours(startTime, endTime, 1);
    const mode = input.attendanceMode ?? "manual";
    const lockNow = input.isLocked ? nowMysqlDateTime() : null;

    const [insertRes] = await exec.insert(attendanceSession).values({
      slotId: input.slotId ?? null,
      offeringId,
      sectionId,
      sessionDate: input.sessionDate,
      startTime,
      endTime,
      durationHours: duration.toFixed(2),
      takenBy,
      sessionType: resolvedType?.code ?? input.sessionTypeCode ?? "theory",
      sessionTypeId: resolvedType?.valueId ?? input.sessionTypeId ?? null,
      attendanceMode: mode,
      isLocked: input.isLocked ? 1 : 0,
      lockedAt: lockNow,
      lockedBy: input.isLocked ? (input.actorUserId ?? null) : null,
      remarks: input.remarks ?? null,
      isActive: 1,
      createdAt: await firstSavedAt(),
      createdBy: input.actorUserId ?? null,
    });

    const sessionId = Number(insertRes.insertId);

    await recordAudit(
      {
        userId: input.actorUserId ?? null,
        action: "attendance.session.create",
        entityName: "attendance_session",
        entityId: sessionId,
        newValue: {
          slotId: input.slotId ?? null,
          offeringId,
          sectionId,
          sessionDate: input.sessionDate,
          startTime,
          endTime,
          durationHours: duration,
          sessionType: resolvedType?.code ?? input.sessionTypeCode ?? "theory",
          attendanceMode: mode,
        },
      },
      exec,
    );

    return { sessionId, created: true };
  };

  return txOrDb ? runner(txOrDb) : withTransaction(runner);
}

export const CORRECTION_OVER = "The time to correct this attendance is over.";
export const ASK_TO_CHANGE = "Ask the batch coordinator, the Principal or the Vice-Principal to change it.";

/** Attendance that can't be saved, said in words for the person saving. */
export class SaveRefused extends Error {}

/** When this attendance was first saved, in milliseconds. */
export async function sessionSavedAt(sessionId: number, exec: DbExecutor = db): Promise<number> {
  const [row] = await exec
    .select({ at: sql<number>`unix_timestamp(${attendanceSession.createdAt})` })
    .from(attendanceSession)
    .where(eq(attendanceSession.sessionId, sessionId))
    .limit(1);
  return row ? Number(row.at) * 1000 : Date.now();
}

export type SaveAttendanceRecordInput = {
  enrollmentId: number;
  statusCode: string;
  remark?: string | null;
};

export type SaveAttendanceRecordsParams = {
  sessionId: number;
  records: SaveAttendanceRecordInput[];
  actorUserId: number | null;
  canEditLocked?: boolean;
  /** Somebody else's class (a batch coordinator): only with a reason, however recent. */
  correcting?: boolean;
  unlockReason?: string | null;
  remarks?: string | null;
  takenByStaffId?: number | null;
  durationHours?: number | null;
  startTime?: string | null;
  endTime?: string | null;
  sessionTypeCode?: string | null;
  lockAfterSave?: boolean;
  bypassInitialPastDateLock?: boolean;
};

/**
 * Service function for C8, C17, and C18:
 * saves/updates attendance records for a session, enforces lock + edit_locked + reason + audit,
 * and recomputes ATTENDANCE_SUMMARY for affected enrollments in the offering.
 */
export async function saveAttendanceRecords(
  params: SaveAttendanceRecordsParams,
  txOrDb?: Tx,
): Promise<{ sessionId: number; savedCount: number; isLocked: boolean }> {
  const runner = async (exec: Tx) => {
    const config = await getAttendanceConfig();

    const sessionRows = await exec
      .select()
      .from(attendanceSession)
      .where(
        and(
          eq(attendanceSession.sessionId, params.sessionId),
          eq(attendanceSession.isActive, 1),
        ),
      )
      .limit(1);

    if (sessionRows.length === 0) {
      throw new Error(`Active attendance session #${params.sessionId} not found.`);
    }
    const existingSession = sessionRows[0];

    const existingRecords = await exec
      .select()
      .from(attendanceRecord)
      .where(eq(attendanceRecord.sessionId, params.sessionId))
      .orderBy(asc(attendanceRecord.enrollmentId));

    const effectivelyLocked = isCorrectionOver({
      isLocked: existingSession.isLocked,
      savedAt: await sessionSavedAt(params.sessionId, exec),
      correctHours: config.lockAfterHours,
    });

    const isInitialUnmarkedPopulate =
      existingSession.isLocked === 0 && (params.bypassInitialPastDateLock === true || existingRecords.length === 0);

    const requiresLockAuthorization = (effectivelyLocked || params.correcting === true) && !isInitialUnmarkedPopulate;

    if (requiresLockAuthorization) {
      if (!params.canEditLocked) {
        throw new SaveRefused(`${CORRECTION_OVER} ${ASK_TO_CHANGE}`);
      }
      const trimmedReason = params.unlockReason?.trim() ?? "";
      if (trimmedReason.length < 3) {
        throw new SaveRefused("Write the reason for the change.");
      }
    }

    if (params.records.length === 0) {
      throw new Error("No student attendance records were supplied to save.");
    }

    const resolvedRows = params.records.map((rec) => {
      const master = resolveStatusMaster(config.statuses, rec.statusCode);
      if (!master && config.statuses.length > 0) {
        throw new Error(`Unknown attendance status '${rec.statusCode}'.`);
      }
      return {
        enrollmentId: rec.enrollmentId,
        status: master?.code ?? rec.statusCode.trim().toLowerCase(),
        statusId: master?.valueId ?? null,
        remark: rec.remark?.trim() || null,
      };
    });

    const nextStartTime =
      params.startTime !== undefined ? params.startTime : existingSession.startTime;
    const nextEndTime =
      params.endTime !== undefined ? params.endTime : existingSession.endTime;
    const nextDuration =
      params.durationHours != null && params.durationHours > 0
        ? roundHours(params.durationHours)
        : nextStartTime !== existingSession.startTime ||
            nextEndTime !== existingSession.endTime
          ? computeDurationHours(
              nextStartTime,
              nextEndTime,
              Number(existingSession.durationHours) || 1,
            )
          : Number(existingSession.durationHours) || 1;

    const resolvedType =
      params.sessionTypeCode !== undefined
        ? resolveSessionTypeMaster(config.sessionTypes, params.sessionTypeCode, null)
        : null;

    const shouldBeLocked = params.lockAfterSave === true || existingSession.isLocked === 1;

    await exec
      .update(attendanceSession)
      .set({
        startTime: nextStartTime,
        endTime: nextEndTime,
        durationHours: nextDuration.toFixed(2),
        ...(resolvedType
          ? { sessionType: resolvedType.code, sessionTypeId: resolvedType.valueId }
          : {}),
        ...(params.takenByStaffId !== undefined
          ? { takenBy: params.takenByStaffId }
          : {}),
        ...(params.remarks !== undefined ? { remarks: params.remarks } : {}),
        ...(requiresLockAuthorization
          ? { unlockReason: params.unlockReason?.trim() ?? null }
          : {}),
        isLocked: shouldBeLocked ? 1 : 0,
        lockedAt: shouldBeLocked
          ? (existingSession.lockedAt ?? nowMysqlDateTime())
          : existingSession.lockedAt,
        lockedBy: shouldBeLocked
          ? (existingSession.lockedBy ?? params.actorUserId ?? null)
          : existingSession.lockedBy,
      })
      .where(eq(attendanceSession.sessionId, params.sessionId));

    for (const row of resolvedRows) {
      await exec
        .insert(attendanceRecord)
        .values({
          sessionId: params.sessionId,
          enrollmentId: row.enrollmentId,
          status: row.status,
          statusId: row.statusId,
          remark: row.remark,
          updatedBy: params.actorUserId,
        })
        .onDuplicateKeyUpdate({
          set: {
            status: row.status,
            statusId: row.statusId,
            remark: row.remark,
            updatedBy: params.actorUserId,
          },
        });
    }

    const oldSnapshot = existingRecords.map((r) => ({
      enrollmentId: r.enrollmentId,
      status: r.status,
      remark: r.remark,
    }));
    const newSnapshot = resolvedRows.map((r) => ({
      enrollmentId: r.enrollmentId,
      status: r.status,
      remark: r.remark,
    }));

    await recordAudit(
      {
        userId: params.actorUserId,
        action: requiresLockAuthorization
          ? "attendance.session.edit_locked"
          : "attendance.records.save",
        entityName: "attendance_session",
        entityId: params.sessionId,
        oldValue:
          oldSnapshot.length > 0
            ? {
                isLocked: existingSession.isLocked,
                durationHours: existingSession.durationHours,
                records: oldSnapshot,
              }
            : null,
        newValue: {
          offeringId: existingSession.offeringId,
          sessionDate: existingSession.sessionDate,
          durationHours: nextDuration,
          attendanceMode: existingSession.attendanceMode,
          ...(requiresLockAuthorization
            ? { reason: params.unlockReason?.trim() }
            : {}),
          savedCount: resolvedRows.length,
          records: newSnapshot,
        },
      },
      exec,
    );

    const affectedEnrollmentIds = Array.from(
      new Set([
        ...existingRecords.map((r) => r.enrollmentId),
        ...resolvedRows.map((r) => r.enrollmentId),
      ]),
    );

    await recomputeAttendanceSummaryForOffering(
      existingSession.offeringId,
      affectedEnrollmentIds,
      exec,
    );

    await syncStudentHoursForOfferingAttendance(
      {
        offeringId: existingSession.offeringId,
        enrollmentIds: affectedEnrollmentIds,
        actorUserId: params.actorUserId,
      },
      exec,
    );

    return {
      sessionId: params.sessionId,
      savedCount: resolvedRows.length,
      isLocked: shouldBeLocked,
    };
  };

  return txOrDb ? runner(txOrDb) : withTransaction(runner);
}

/**
 * Recomputes ATTENDANCE_SUMMARY for enrollments within one offering.
 */
export async function recomputeAttendanceSummaryForOffering(
  offeringId: number,
  enrollmentIdsFilter?: number[],
  txOrDb?: DbExecutor,
): Promise<{ updatedCount: number }> {
  const exec = txOrDb ?? db;
  const config = await getAttendanceConfig();
  const statusById = new Map<number, MasterValueDTO>(
    config.statuses.map((s) => [s.valueId, s]),
  );
  const statusByCode = new Map<string, MasterValueDTO>(
    config.statuses.map((s) => [s.code.toLowerCase(), s]),
  );
  const typeById = new Map<number, MasterValueDTO>(
    config.sessionTypes.map((t) => [t.valueId, t]),
  );
  const typeByCode = new Map<string, MasterValueDTO>(
    config.sessionTypes.map((t) => [t.code.toLowerCase(), t]),
  );

  const sessions = await exec
    .select()
    .from(attendanceSession)
    .where(
      and(
        eq(attendanceSession.offeringId, offeringId),
        eq(attendanceSession.isActive, 1),
      ),
    );

  const sessionMap = new Map(sessions.map((s) => [s.sessionId, s]));
  const sessionIds = sessions.map((s) => s.sessionId);

  const records =
    sessionIds.length > 0
      ? await exec
          .select()
          .from(attendanceRecord)
          .where(inArray(attendanceRecord.sessionId, sessionIds))
      : [];

  let targetEnrollmentIds = enrollmentIdsFilter ? [...enrollmentIdsFilter] : [];
  if (targetEnrollmentIds.length === 0) {
    const enrolled = await getOfferingEnrollments(offeringId, null);
    const existingSumRows = await exec
      .select({ enrollmentId: attendanceSummary.enrollmentId })
      .from(attendanceSummary)
      .where(eq(attendanceSummary.offeringId, offeringId));

    targetEnrollmentIds = Array.from(
      new Set([
        ...enrolled.map((e) => e.enrollmentId),
        ...records.map((r) => r.enrollmentId),
        ...existingSumRows.map((s) => s.enrollmentId),
      ]),
    );
  }

  if (targetEnrollmentIds.length === 0) {
    return { updatedCount: 0 };
  }

  const targetSet = new Set(targetEnrollmentIds);
  const recordsByEnrollment = new Map<number, typeof records>();
  for (const rec of records) {
    if (!targetSet.has(rec.enrollmentId)) continue;
    const arr = recordsByEnrollment.get(rec.enrollmentId) ?? [];
    arr.push(rec);
    recordsByEnrollment.set(rec.enrollmentId, arr);
  }

  const nowStr = nowMysqlDateTime();
  for (const enrId of targetEnrollmentIds) {
    const enrRecords = recordsByEnrollment.get(enrId) ?? [];
    const entries: AttendanceEntryInput[] = [];

    for (const rec of enrRecords) {
      const sess = sessionMap.get(rec.sessionId);
      if (!sess) continue;
      const stMaster =
        (rec.statusId != null ? statusById.get(rec.statusId) : undefined) ??
        statusByCode.get(rec.status.toLowerCase());
      const typeMaster =
        (sess.sessionTypeId != null ? typeById.get(sess.sessionTypeId) : undefined) ??
        (sess.sessionType ? typeByCode.get(sess.sessionType.toLowerCase()) : undefined);

      entries.push({
        offeringId,
        sessionTypeCode: typeMaster?.code ?? sess.sessionType ?? "theory",
        sessionTypeExtra: typeMaster?.extra ?? null,
        durationHours: Number(sess.durationHours) || 1,
        statusCode: stMaster?.code ?? rec.status,
        statusExtra: stMaster?.extra ?? null,
      });
    }

    const stats = computeAttendanceStats(entries, {
      countLeaveAsPresent: config.countLeaveAsPresent,
    });
    const elig = evaluateOfferingEligibility({
      theoryHoursHeld: stats.theory.hoursHeld,
      theoryPercentage: stats.theory.percentage,
      practicalHoursHeld: stats.practical.hoursHeld,
      practicalPercentage: stats.practical.percentage,
      minTheoryPct: config.minTheoryPct,
      minPracticalPct: config.minPracticalPct,
    });

    await exec
      .insert(attendanceSummary)
      .values({
        enrollmentId: enrId,
        offeringId,
        classesHeld: stats.classesHeld,
        classesAttended: stats.classesAttended,
        hoursHeld: stats.hoursHeld.toFixed(2),
        hoursAttended: stats.hoursAttended.toFixed(2),
        percentage: stats.percentage == null ? null : stats.percentage.toFixed(2),
        isEligibleForExam: elig.eligible ? 1 : 0,
        updatedAt: nowStr,
      })
      .onDuplicateKeyUpdate({
        set: {
          classesHeld: stats.classesHeld,
          classesAttended: stats.classesAttended,
          hoursHeld: stats.hoursHeld.toFixed(2),
          hoursAttended: stats.hoursAttended.toFixed(2),
          percentage: stats.percentage == null ? null : stats.percentage.toFixed(2),
          isEligibleForExam: elig.eligible ? 1 : 0,
          updatedAt: nowStr,
        },
      });
  }

  return { updatedCount: targetEnrollmentIds.length };
}

/**
 * Admin action service: recomputes ATTENDANCE_SUMMARY across every offering.
 */
export async function recomputeAllAttendanceSummaries(
  actorUserId?: number | null,
): Promise<{ offeringsProcessed: number; enrollmentsUpdated: number }> {
  return withTransaction(async (tx) => {
    const [offeringRows, sessionOfferings, summaryOfferings] = await Promise.all([
      tx
        .select({ offeringId: courseOffering.offeringId })
        .from(courseOffering)
        .where(eq(courseOffering.isActive, 1)),
      tx
        .selectDistinct({ offeringId: attendanceSession.offeringId })
        .from(attendanceSession),
      tx
        .selectDistinct({ offeringId: attendanceSummary.offeringId })
        .from(attendanceSummary),
    ]);

    const offeringIds = Array.from(
      new Set([
        ...offeringRows.map((o) => o.offeringId),
        ...sessionOfferings.map((o) => o.offeringId),
        ...summaryOfferings.map((o) => o.offeringId),
      ]),
    );

    let totalUpdated = 0;
    for (const offId of offeringIds) {
      const res = await recomputeAttendanceSummaryForOffering(offId, undefined, tx);
      totalUpdated += res.updatedCount;
    }

    await recordAudit(
      {
        userId: actorUserId ?? null,
        action: "attendance.summary.recompute_all",
        entityName: "attendance_summary",
        entityId: "all",
        newValue: {
          offeringsProcessed: offeringIds.length,
          enrollmentsUpdated: totalUpdated,
        },
      },
      tx,
    );

    return {
      offeringsProcessed: offeringIds.length,
      enrollmentsUpdated: totalUpdated,
    };
  });
}

export type OfferingAttendanceDTO = {
  offeringId: number;
  courseId: number;
  courseCode: string;
  courseTitle: string;
  academicYearLabel: string;
  semesterOrYear: number | null;
  classesHeld: number;
  classesAttended: number;
  hoursHeld: number;
  hoursAttended: number;
  percentage: number | null;
  theory: AttendanceStatsBucket;
  practical: AttendanceStatsBucket;
  isEligible: boolean;
  ineligibilityReasons: string[];
  /** Below the minimum with enough classes held to say so. Exams go by `isEligible`. */
  isLow: boolean;
};

export type EnrollmentAttendanceSummaryDTO = {
  enrollmentId: number;
  totalClassesHeld: number;
  totalClassesAttended: number;
  totalHoursHeld: number;
  totalHoursAttended: number;
  overallPercentage: number | null;
  theory: AttendanceStatsBucket;
  practical: AttendanceStatsBucket;
  minTheoryPct: number;
  minPracticalPct: number;
  countLeaveAsPresent: boolean;
  isEligible: boolean;
  reasons: string[];
  lowAfterClasses: number;
  /** The low subjects, weakest first; those with too few classes to judge are not among them. */
  low: WeakSubject[];
  offerings: OfferingAttendanceDTO[];
};

/** The subjects someone is low in, weakest first. */
const lowSubjects = (subjects: readonly SubjectAttendance[], config: Pick<AttendanceConfigDTO, "minTheoryPct" | "minPracticalPct">) => {
  const own = studentStanding(subjects, { theory: config.minTheoryPct, practical: config.minPracticalPct }, 0);
  return own.level === "low" ? own.subjects : [];
};

/**
 * Exported service function (for C8, C9, C12, C14):
 * returns subject-wise (offering-wise) attendance with theory/practical splits for an enrollment.
 */
export async function getAttendanceByOffering(
  enrollmentId: number,
): Promise<OfferingAttendanceDTO[]> {
  const [config, enrRows] = await Promise.all([
    getAttendanceConfig(),
    db
      .select({
        enrollmentId: enrollment.enrollmentId,
        batchId: enrollment.batchId,
        ayId: enrollment.ayId,
      })
      .from(enrollment)
      .where(eq(enrollment.enrollmentId, enrollmentId))
      .limit(1),
  ]);

  if (enrRows.length === 0) return [];
  const enr = enrRows[0];

  const [offeringRows, recordRows, summaryRows] = await Promise.all([
    db
      .select({
        offeringId: courseOffering.offeringId,
        courseId: course.courseId,
        courseCode: course.code,
        courseTitle: course.title,
        academicYearLabel: academicYear.label,
        semesterOrYear: curriculumCourse.yearNo,
      })
      .from(courseOffering)
      .innerJoin(curriculumCourse, eq(courseOffering.ccId, curriculumCourse.ccId))
      .innerJoin(course, eq(curriculumCourse.courseId, course.courseId))
      .innerJoin(academicYear, eq(courseOffering.ayId, academicYear.ayId))
      .where(
        and(
          eq(courseOffering.batchId, enr.batchId),
          eq(courseOffering.ayId, enr.ayId),
          eq(courseOffering.isActive, 1),
        ),
      )
      .orderBy(asc(course.code)),
    db
      .select({
        offeringId: attendanceSession.offeringId,
        sessionType: attendanceSession.sessionType,
        sessionTypeId: attendanceSession.sessionTypeId,
        durationHours: attendanceSession.durationHours,
        status: attendanceRecord.status,
        statusId: attendanceRecord.statusId,
      })
      .from(attendanceRecord)
      .innerJoin(
        attendanceSession,
        eq(attendanceRecord.sessionId, attendanceSession.sessionId),
      )
      .where(
        and(
          eq(attendanceRecord.enrollmentId, enrollmentId),
          eq(attendanceSession.isActive, 1),
        ),
      ),
    db
      .select()
      .from(attendanceSummary)
      .where(eq(attendanceSummary.enrollmentId, enrollmentId)),
  ]);

  const statusById = new Map(config.statuses.map((s) => [s.valueId, s]));
  const statusByCode = new Map(
    config.statuses.map((s) => [s.code.toLowerCase(), s]),
  );
  const typeById = new Map(config.sessionTypes.map((t) => [t.valueId, t]));
  const typeByCode = new Map(
    config.sessionTypes.map((t) => [t.code.toLowerCase(), t]),
  );

  // Merge offerings in current batch+AY with any offering that has summary/record rows
  const extraOfferingIds = Array.from(
    new Set([
      ...recordRows.map((r) => r.offeringId),
      ...summaryRows.map((s) => s.offeringId),
    ]),
  ).filter((id) => !offeringRows.some((o) => o.offeringId === id));

  const extraOfferings =
    extraOfferingIds.length > 0
      ? await db
          .select({
            offeringId: courseOffering.offeringId,
            courseId: course.courseId,
            courseCode: course.code,
            courseTitle: course.title,
            academicYearLabel: academicYear.label,
            semesterOrYear: curriculumCourse.yearNo,
          })
          .from(courseOffering)
          .innerJoin(curriculumCourse, eq(courseOffering.ccId, curriculumCourse.ccId))
          .innerJoin(course, eq(curriculumCourse.courseId, course.courseId))
          .innerJoin(academicYear, eq(courseOffering.ayId, academicYear.ayId))
          .where(inArray(courseOffering.offeringId, extraOfferingIds))
      : [];

  const allOfferings = [...offeringRows, ...extraOfferings];
  const entriesByOffering = new Map<number, AttendanceEntryInput[]>();

  for (const row of recordRows) {
    const stMaster =
      (row.statusId != null ? statusById.get(row.statusId) : undefined) ??
      statusByCode.get(row.status.toLowerCase());
    const typeMaster =
      (row.sessionTypeId != null ? typeById.get(row.sessionTypeId) : undefined) ??
      (row.sessionType ? typeByCode.get(row.sessionType.toLowerCase()) : undefined);

    const list = entriesByOffering.get(row.offeringId) ?? [];
    list.push({
      offeringId: row.offeringId,
      sessionTypeCode: typeMaster?.code ?? row.sessionType ?? "theory",
      sessionTypeExtra: typeMaster?.extra ?? null,
      durationHours: Number(row.durationHours) || 1,
      statusCode: stMaster?.code ?? row.status,
      statusExtra: stMaster?.extra ?? null,
    });
    entriesByOffering.set(row.offeringId, list);
  }

  return allOfferings.map((off) => {
    const entries = entriesByOffering.get(off.offeringId) ?? [];
    const stats = computeAttendanceStats(entries, {
      countLeaveAsPresent: config.countLeaveAsPresent,
    });
    const elig = evaluateOfferingEligibility({
      theoryHoursHeld: stats.theory.hoursHeld,
      theoryPercentage: stats.theory.percentage,
      practicalHoursHeld: stats.practical.hoursHeld,
      practicalPercentage: stats.practical.percentage,
      minTheoryPct: config.minTheoryPct,
      minPracticalPct: config.minPracticalPct,
    });

    return {
      offeringId: off.offeringId,
      courseId: off.courseId,
      courseCode: off.courseCode,
      courseTitle: off.courseTitle,
      academicYearLabel: off.academicYearLabel,
      semesterOrYear: off.semesterOrYear,
      classesHeld: stats.classesHeld,
      classesAttended: stats.classesAttended,
      hoursHeld: stats.hoursHeld,
      hoursAttended: stats.hoursAttended,
      percentage: stats.percentage,
      theory: stats.theory,
      practical: stats.practical,
      isEligible: elig.eligible,
      ineligibilityReasons: elig.reasons,
      isLow: lowSubjects([judgedSubject({ title: off.courseTitle, ...stats }, config.lowAfterClasses)], config).length > 0,
    };
  });
}

/**
 * Exported service function (for C8, C9, C12, C14):
 * returns overall attendance metrics + theory/practical breakdown + exam eligibility for an enrollment.
 */
export async function getAttendanceSummary(
  enrollmentId: number,
): Promise<EnrollmentAttendanceSummaryDTO> {
  const [config, offerings] = await Promise.all([
    getAttendanceConfig(),
    getAttendanceByOffering(enrollmentId),
  ]);

  let totalClassesHeld = 0;
  let totalClassesAttended = 0;
  let totalHoursHeld = 0;
  let totalHoursAttended = 0;

  let theoryClassesHeld = 0;
  let theoryClassesAttended = 0;
  let theoryHoursHeld = 0;
  let theoryHoursAttended = 0;

  let practicalClassesHeld = 0;
  let practicalClassesAttended = 0;
  let practicalHoursHeld = 0;
  let practicalHoursAttended = 0;

  for (const off of offerings) {
    totalClassesHeld += off.classesHeld;
    totalClassesAttended += off.classesAttended;
    totalHoursHeld += off.hoursHeld;
    totalHoursAttended += off.hoursAttended;

    theoryClassesHeld += off.theory.classesHeld;
    theoryClassesAttended += off.theory.classesAttended;
    theoryHoursHeld += off.theory.hoursHeld;
    theoryHoursAttended += off.theory.hoursAttended;

    practicalClassesHeld += off.practical.classesHeld;
    practicalClassesAttended += off.practical.classesAttended;
    practicalHoursHeld += off.practical.hoursHeld;
    practicalHoursAttended += off.practical.hoursAttended;
  }

  const theoryBucket: AttendanceStatsBucket = {
    classesHeld: theoryClassesHeld,
    classesAttended: theoryClassesAttended,
    hoursHeld: roundHours(theoryHoursHeld),
    hoursAttended: roundHours(theoryHoursAttended),
    percentage: roundAttendancePct(theoryHoursAttended, theoryHoursHeld),
  };

  const practicalBucket: AttendanceStatsBucket = {
    classesHeld: practicalClassesHeld,
    classesAttended: practicalClassesAttended,
    hoursHeld: roundHours(practicalHoursHeld),
    hoursAttended: roundHours(practicalHoursAttended),
    percentage: roundAttendancePct(practicalHoursAttended, practicalHoursHeld),
  };

  const elig = evaluateEnrollmentEligibility({
    theoryPercentage: theoryBucket.percentage,
    practicalPercentage: practicalBucket.percentage,
    minTheoryPct: config.minTheoryPct,
    minPracticalPct: config.minPracticalPct,
    offerings: offerings.map((o) => ({
      offeringId: o.offeringId,
      courseCode: o.courseCode,
      courseTitle: o.courseTitle,
      theoryHoursHeld: o.theory.hoursHeld,
      theoryPercentage: o.theory.percentage,
      practicalHoursHeld: o.practical.hoursHeld,
      practicalPercentage: o.practical.percentage,
      overallPercentage: o.percentage,
    })),
  });

  return {
    enrollmentId,
    totalClassesHeld,
    totalClassesAttended,
    totalHoursHeld: roundHours(totalHoursHeld),
    totalHoursAttended: roundHours(totalHoursAttended),
    overallPercentage: roundAttendancePct(totalHoursAttended, totalHoursHeld),
    theory: theoryBucket,
    practical: practicalBucket,
    minTheoryPct: config.minTheoryPct,
    minPracticalPct: config.minPracticalPct,
    countLeaveAsPresent: config.countLeaveAsPresent,
    isEligible: elig.eligible,
    reasons: elig.reasons,
    lowAfterClasses: config.lowAfterClasses,
    low: lowSubjects(offerings.map((o) => judgedSubject({ ...o, title: o.courseTitle }, config.lowAfterClasses)), config),
    offerings,
  };
}

/**
 * Exported service function (for C14 Exams & Eligibility):
 * evaluates overall & offering exam eligibility returning `{ eligible, reasons }`.
 */
export async function isEligible(
  enrollmentId: number,
): Promise<{
  eligible: boolean;
  reasons: string[];
  theoryPercentage: number | null;
  practicalPercentage: number | null;
  overallPercentage: number | null;
}> {
  const summary = await getAttendanceSummary(enrollmentId);
  return {
    eligible: summary.isEligible,
    reasons: summary.reasons,
    theoryPercentage: summary.theory.percentage,
    practicalPercentage: summary.practical.percentage,
    overallPercentage: summary.overallPercentage,
  };
}

export type TakeRosterStudentDTO = {
  enrollmentId: number;
  studentId: number;
  admissionNo: string;
  rollNo: string | null;
  fullName: string;
  sectionName: string | null;
  /** The saved mark, else what the student starts with. */
  statusCode: string;
  remark: string | null;
  /** Approved leave on this day. Its reason stays with the office. */
  approvedLeave: { preMarkedCode: LeaveMark; fromDate: string; toDate: string } | null;
  onHospitalDuty: boolean;
  /** The last day of a suspension that covers this day. */
  suspendedTo: string | null;
};

export type TakeSessionContextDTO = {
  sessionId: number | null;
  slotId: number | null;
  offeringId: number;
  courseCode: string;
  courseTitle: string;
  batchId: number;
  batchName: string;
  programmeName: string;
  sectionId: number | null;
  sectionName: string | null;
  sessionDate: string;
  startTime: string | null;
  endTime: string | null;
  sessionTypeCode: string;
  /** The time to correct it is over. */
  isEffectivelyLocked: boolean;
  lockAfterHours: number;
  /** Tells whether the saved marks changed since the page was opened. */
  version: string | null;
  holidayTitle: string | null;
  takenByName: string | null;
  /** What a student on hospital duty is marked with. */
  hospitalCode: ReturnType<typeof hospitalDutyCode>;
  roster: TakeRosterStudentDTO[];
};

/**
 * Who belongs on the register of a class: the students of the batch or section
 * who had joined by that day, and everyone already marked in it.
 */
export async function getRegisterStudents(
  p: { offeringId: number; sectionId: number | null; sessionDate: string; sessionId: number | null },
) {
  const [current, marked] = await Promise.all([
    getOfferingEnrollments(p.offeringId, p.sectionId),
    p.sessionId === null
      ? []
      : db
          .select({
            enrollmentId: enrollment.enrollmentId,
            studentId: student.studentId,
            admissionNo: student.admissionNo,
            name: student.name,
            rollNo: rollNoShown,
          })
          .from(attendanceRecord)
          .innerJoin(enrollment, eq(attendanceRecord.enrollmentId, enrollment.enrollmentId))
          .innerJoin(student, eq(enrollment.studentId, student.studentId))
          .where(eq(attendanceRecord.sessionId, p.sessionId)),
  ]);
  const has = new Set(marked.map((x) => x.enrollmentId));
  const joined = current.filter((x) => !has.has(x.enrollmentId) && (!x.admissionDate || x.admissionDate <= p.sessionDate));
  return [...marked, ...joined]
    .map((x) => ({ enrollmentId: x.enrollmentId, studentId: x.studentId, admissionNo: x.admissionNo, name: x.name, rollNo: x.rollNo }))
    .sort(
      (a, b) =>
        (a.rollNo ?? "").localeCompare(b.rollNo ?? "", undefined, { numeric: true }) || a.name.localeCompare(b.name),
    );
}

/** Changes whenever a mark, a remark or the time of a saved class changes. */
export async function registerVersion(sessionId: number, exec: DbExecutor = db): Promise<string> {
  const [[head], rows] = await Promise.all([
    exec
      .select({
        startTime: attendanceSession.startTime,
        endTime: attendanceSession.endTime,
        type: attendanceSession.sessionType,
        isActive: attendanceSession.isActive,
      })
      .from(attendanceSession)
      .where(eq(attendanceSession.sessionId, sessionId))
      .limit(1),
    exec
      .select({ id: attendanceRecord.enrollmentId, status: attendanceRecord.status, remark: attendanceRecord.remark })
      .from(attendanceRecord)
      .where(eq(attendanceRecord.sessionId, sessionId))
      .orderBy(asc(attendanceRecord.enrollmentId)),
  ]);
  return createHash("sha1").update(JSON.stringify([head, rows])).digest("base64url");
}

/** One class to mark or correct: its students with their saved or starting marks. */
export async function getSessionRosterForTake(params: {
  sessionId?: number | null;
  slotId?: number | null;
  offeringId?: number | null;
  sectionId?: number | null;
  sessionDate: string;
}): Promise<TakeSessionContextDTO | null> {
  const config = await getAttendanceConfig();
  let existing: typeof attendanceSession.$inferSelect | null = null;
  if (params.sessionId != null || params.slotId != null) {
    [existing = null] = await db
      .select()
      .from(attendanceSession)
      .where(
        and(
          params.sessionId != null
            ? eq(attendanceSession.sessionId, params.sessionId)
            : and(eq(attendanceSession.slotId, params.slotId!), eq(attendanceSession.sessionDate, params.sessionDate)),
          eq(attendanceSession.isActive, 1),
        ),
      )
      .limit(1);
    if (!existing && params.sessionId != null) return null;
  }

  let offeringId = existing?.offeringId ?? params.offeringId ?? null;
  let sectionId = existing ? existing.sectionId : (params.sectionId ?? null);
  const sessionDate = existing?.sessionDate ?? params.sessionDate;
  let startTime = existing?.startTime ?? null;
  let endTime = existing?.endTime ?? null;
  let takenByStaffId = existing?.takenBy ?? null;
  let typeCode: string | null = existing?.sessionType ?? null;
  const slotId = existing?.slotId ?? params.slotId ?? null;

  if (slotId != null && !existing) {
    const [slot] = await db
      .select({
        offeringId: timetableSlot.offeringId,
        sectionId: timetableSlot.sectionId,
        startTime: timetableSlot.startTime,
        endTime: timetableSlot.endTime,
        staffId: timetableSlot.staffId,
        slotType: timetableSlot.slotType,
        slotTypeCode: masterValue.code,
      })
      .from(timetableSlot)
      .leftJoin(masterValue, eq(timetableSlot.slotTypeId, masterValue.valueId))
      .where(eq(timetableSlot.slotId, slotId))
      .limit(1);
    if (!slot) return null;
    ({ offeringId, sectionId, startTime, endTime } = slot);
    takenByStaffId = slot.staffId;
    typeCode = slot.slotTypeCode ?? slot.slotType ?? null;
  }
  if (!offeringId) return null;

  const [off] = await db
    .select({
      batchId: courseOffering.batchId,
      batchName: batch.name,
      programmeName: programme.name,
      courseCode: course.code,
      courseTitle: course.title,
    })
    .from(courseOffering)
    .innerJoin(batch, eq(courseOffering.batchId, batch.batchId))
    .innerJoin(programme, eq(batch.programmeId, programme.programmeId))
    .innerJoin(curriculumCourse, eq(courseOffering.ccId, curriculumCourse.ccId))
    .innerJoin(course, eq(curriculumCourse.courseId, course.courseId))
    .where(eq(courseOffering.offeringId, offeringId))
    .limit(1);
  if (!off) return null;

  const sessionId = existing?.sessionId ?? null;
  const [students, records, holidayTitle, staffRows, sections, savedAt, version] = await Promise.all([
    getRegisterStudents({ offeringId, sectionId, sessionDate, sessionId }),
    sessionId === null ? [] : db.select().from(attendanceRecord).where(eq(attendanceRecord.sessionId, sessionId)),
    whyNoClasses(sessionDate, off.batchId),
    takenByStaffId === null
      ? []
      : db.select({ name: staff.name }).from(staff).where(eq(staff.staffId, takenByStaffId)).limit(1),
    db.select({ sectionId: section.sectionId, name: section.name }).from(section).where(eq(section.batchId, off.batchId)),
    sessionId === null ? 0 : sessionSavedAt(sessionId),
    sessionId === null ? null : registerVersion(sessionId),
  ]);
  const ids = students.map((x) => x.enrollmentId);
  const [leaves, suspended, duty, inSection] = await Promise.all([
    leavesOn(ids, sessionDate),
    suspendedOn(ids, sessionDate),
    listHospitalDuty(ids, sessionDate, sessionDate),
    sectionId !== null || sections.length === 0 || ids.length === 0
      ? []
      : db
          .select({ enrollmentId: enrollment.enrollmentId, sectionId: enrollment.sectionId })
          .from(enrollment)
          .where(inArray(enrollment.enrollmentId, ids)),
  ]);
  const onDuty = new Set(duty.map((x) => x.enrollmentId));
  const hospitalCode = hospitalDutyCode(config.statuses);
  const saved = new Map(records.map((r) => [r.enrollmentId, r]));
  const statusById = new Map(config.statuses.map((x) => [x.valueId, x]));
  const sectionNames = new Map(sections.map((x) => [x.sectionId, x.name]));
  const sectionOf = new Map(inSection.map((x) => [x.enrollmentId, x.sectionId]));

  const roster = students.map((st): TakeRosterStudentDTO => {
    const mark = saved.get(st.enrollmentId);
    const known = mark?.statusId != null ? statusById.get(mark.statusId) : undefined;
    const code = mark ? (known?.code ?? mark.status) : null;
    const leave = leaves.get(st.enrollmentId) ?? null;
    const ownSection = sectionOf.get(st.enrollmentId);
    return {
      enrollmentId: st.enrollmentId,
      studentId: st.studentId,
      admissionNo: st.admissionNo,
      rollNo: st.rollNo,
      fullName: st.name,
      // Said only when a class is for the whole batch and the batch has sections.
      sectionName: ownSection ? (sectionNames.get(ownSection) ?? null) : null,
      statusCode: code ?? startingMark({ leave: leave?.mark ?? null, hospital: onDuty.has(st.enrollmentId) ? hospitalCode : null, suspended: suspended.has(st.enrollmentId) }),
      // Earlier, the reason of a leave was copied into the remark; it isn't shown to teachers.
      remark: mark && code && markOf(code, known?.extra) !== "leave" ? mark.remark : null,
      approvedLeave: leave ? { preMarkedCode: leave.mark, fromDate: leave.from, toDate: leave.to } : null,
      onHospitalDuty: onDuty.has(st.enrollmentId),
      suspendedTo: suspended.get(st.enrollmentId)?.to ?? null,
    };
  });

  return {
    sessionId,
    slotId,
    offeringId,
    ...off,
    sectionId,
    sectionName: sectionId === null ? null : (sectionNames.get(sectionId) ?? null),
    sessionDate,
    startTime,
    endTime,
    sessionTypeCode: resolveSessionTypeMaster(config.sessionTypes, typeCode, existing?.sessionTypeId ?? null)?.code ?? "theory",
    isEffectivelyLocked:
      existing !== null && records.length > 0 && isCorrectionOver({ isLocked: existing.isLocked, savedAt, correctHours: config.lockAfterHours }),
    lockAfterHours: config.lockAfterHours,
    version,
    holidayTitle,
    takenByName: staffRows[0]?.name ?? null,
    hospitalCode,
    roster,
  };
}

export type ShortageStudentItemDTO = {
  enrollmentId: number;
  studentId: number;
  admissionNo: string;
  rollNo: string | null;
  studentName: string;
  batchId: number;
  batchName: string;
  programmeName: string;
  sectionId: number | null;
  sectionName: string | null;
  studentEmail: string | null;
  /** Their login, for the bell. */
  userId: number | null;
  guardianName: string | null;
  guardianEmail: string | null;
  classesHeld: number;
  classesAttended: number;
  hoursHeld: number;
  hoursAttended: number;
  overallPercentage: number | null;
  theoryPercentage: number | null;
  practicalPercentage: number | null;
  isEligible: boolean;
  reasons: string[];
  shortSubjects: Array<{
    offeringId: number;
    courseCode: string;
    courseTitle: string;
    percentage: number | null;
    classesHeld: number;
    classesAttended: number;
  }>;
  /** Every subject with a class held so far; a part with too few classes to judge has no percentage. */
  subjects: SubjectAttendance[];
  /** Low in so many subjects. */
  lowSubjects: number;
  /** Theory and practical of each subject with every class counted; only when asked for. */
  parts?: SubjectParts[];
};

export type SubjectParts = { offeringId: number; theory: AttendanceStatsBucket; practical: AttendanceStatsBucket };

/**
 * The attendance of the students of a batch, section or subject, or of all: only those below
 * the minimum, or everyone with `includeAll`.
 */
export async function getShortageList(filters?: {
  ayId?: number | null;
  batchId?: number | null;
  sectionId?: number | null;
  offeringId?: number | null;
  /** Only these batches (what the viewer may see); null or left out: any. */
  batchIds?: readonly number[] | null;
  enrollmentIds?: readonly number[];
  includeAll?: boolean;
  /** With `ayId`: everyone who studied in that year, also those promoted or kept back since. */
  earlierYear?: boolean;
  /** Also theory and practical of each subject. */
  withParts?: boolean;
}): Promise<{
  config: AttendanceConfigDTO;
  students: ShortageStudentItemDTO[];
}> {
  const config = await getAttendanceConfig();
  if (filters?.batchIds?.length === 0 || filters?.enrollmentIds?.length === 0) return { config, students: [] };

  const enrWhere = [inArray(enrollment.status, filters?.earlierYear ? [...STUDIED] : await reportStatuses(filters ?? {}))];
  if (filters?.ayId) enrWhere.push(eq(enrollment.ayId, filters.ayId));
  if (filters?.batchId) enrWhere.push(eq(enrollment.batchId, filters.batchId));
  if (filters?.sectionId) enrWhere.push(eq(enrollment.sectionId, filters.sectionId));
  if (filters?.batchIds) enrWhere.push(inArray(enrollment.batchId, [...filters.batchIds]));
  if (filters?.enrollmentIds) enrWhere.push(inArray(enrollment.enrollmentId, [...filters.enrollmentIds]));

  // If offeringId is supplied without batchId, restrict enrollments to that offering's batch+AY
  let offeringMeta: { batchId: number; ayId: number; courseCode: string; courseTitle: string } | null =
    null;
  if (filters?.offeringId) {
    const offRows = await db
      .select({
        batchId: courseOffering.batchId,
        ayId: courseOffering.ayId,
        courseCode: course.code,
        courseTitle: course.title,
      })
      .from(courseOffering)
      .innerJoin(curriculumCourse, eq(courseOffering.ccId, curriculumCourse.ccId))
      .innerJoin(course, eq(curriculumCourse.courseId, course.courseId))
      .where(eq(courseOffering.offeringId, filters.offeringId))
      .limit(1);
    if (offRows.length === 0) {
      return { config, students: [] };
    }
    offeringMeta = offRows[0];
    enrWhere.push(eq(enrollment.batchId, offeringMeta.batchId));
    enrWhere.push(eq(enrollment.ayId, offeringMeta.ayId));
  }

  const enrRows = await db
    .select({
      enrollmentId: enrollment.enrollmentId,
      studentId: student.studentId,
      admissionNo: student.admissionNo,
      rollNo: rollNoShown,
      studentName: student.name,
      studentEmail: student.email,
      userId: userAccount.userId,
      userEmail: userAccount.email,
      batchId: batch.batchId,
      batchName: batch.name,
      programmeName: programme.name,
      sectionId: enrollment.sectionId,
      sectionName: section.name,
      ayId: enrollment.ayId,
    })
    .from(enrollment)
    .innerJoin(student, eq(enrollment.studentId, student.studentId))
    .innerJoin(batch, eq(enrollment.batchId, batch.batchId))
    .innerJoin(programme, eq(batch.programmeId, programme.programmeId))
    .leftJoin(section, eq(enrollment.sectionId, section.sectionId))
    .leftJoin(userAccount, eq(student.userId, userAccount.userId))
    .where(and(...enrWhere))
    .orderBy(asc(batch.name), asc(rollNoShown), asc(student.name));

  if (enrRows.length === 0) {
    return { config, students: [] };
  }

  const enrIds = enrRows.map((e) => e.enrollmentId);
  const studentIds = Array.from(new Set(enrRows.map((e) => e.studentId)));
  const batchIds = Array.from(new Set(enrRows.map((e) => e.batchId)));

  const [guardianRows, offeringRows, rawRecordRows] = await Promise.all([
    db
      .select({
        studentId: guardian.studentId,
        fullName: guardian.name,
        email: guardian.email,
        isPrimary: guardian.isPrimary,
      })
      .from(guardian)
      .where(and(inArray(guardian.studentId, studentIds), eq(guardian.isActive, 1))),
    db
      .select({
        offeringId: courseOffering.offeringId,
        courseCode: course.code,
        courseTitle: course.title,
      })
      .from(courseOffering)
      .innerJoin(curriculumCourse, eq(courseOffering.ccId, curriculumCourse.ccId))
      .innerJoin(course, eq(curriculumCourse.courseId, course.courseId))
      .where(
        and(
          // Also subjects switched off since: their classes still count and need a name.
          inArray(courseOffering.batchId, batchIds),
          ...(filters?.offeringId
            ? [eq(courseOffering.offeringId, filters.offeringId)]
            : []),
        ),
      ),
    db
      .select({
        enrollmentId: attendanceRecord.enrollmentId,
        offeringId: attendanceSession.offeringId,
        sessionType: attendanceSession.sessionType,
        sessionTypeId: attendanceSession.sessionTypeId,
        durationHours: attendanceSession.durationHours,
        status: attendanceRecord.status,
        statusId: attendanceRecord.statusId,
      })
      .from(attendanceRecord)
      .innerJoin(
        attendanceSession,
        eq(attendanceRecord.sessionId, attendanceSession.sessionId),
      )
      .where(
        and(
          inArray(attendanceRecord.enrollmentId, enrIds),
          eq(attendanceSession.isActive, 1),
          ...(filters?.offeringId
            ? [eq(attendanceSession.offeringId, filters.offeringId)]
            : []),
        ),
      ),
  ]);

  const guardianByStudent = new Map<
    number,
    { name: string | null; email: string | null }
  >();
  for (const g of guardianRows) {
    const existing = guardianByStudent.get(g.studentId);
    if (!existing || g.isPrimary === 1 || (!existing.email && g.email)) {
      guardianByStudent.set(g.studentId, { name: g.fullName, email: g.email });
    }
  }

  const offCourseById = new Map(offeringRows.map((o) => [o.offeringId, o]));
  const statusById = new Map(config.statuses.map((s) => [s.valueId, s]));
  const statusByCode = new Map(
    config.statuses.map((s) => [s.code.toLowerCase(), s]),
  );
  const typeById = new Map(config.sessionTypes.map((t) => [t.valueId, t]));
  const typeByCode = new Map(
    config.sessionTypes.map((t) => [t.code.toLowerCase(), t]),
  );

  const entriesByEnr = new Map<number, AttendanceEntryInput[]>();
  for (const r of rawRecordRows) {
    const stMaster =
      (r.statusId != null ? statusById.get(r.statusId) : undefined) ??
      statusByCode.get(r.status.toLowerCase());
    const typeMaster =
      (r.sessionTypeId != null ? typeById.get(r.sessionTypeId) : undefined) ??
      (r.sessionType ? typeByCode.get(r.sessionType.toLowerCase()) : undefined);

    const list = entriesByEnr.get(r.enrollmentId) ?? [];
    list.push({
      offeringId: r.offeringId,
      sessionTypeCode: typeMaster?.code ?? r.sessionType ?? "theory",
      sessionTypeExtra: typeMaster?.extra ?? null,
      durationHours: Number(r.durationHours) || 1,
      statusCode: stMaster?.code ?? r.status,
      statusExtra: stMaster?.extra ?? null,
    });
    entriesByEnr.set(r.enrollmentId, list);
  }

  const result: ShortageStudentItemDTO[] = [];
  for (const enr of enrRows) {
    const entries = entriesByEnr.get(enr.enrollmentId) ?? [];
    if (entries.length === 0 && !filters?.includeAll) {
      continue;
    }

    const overallStats = computeAttendanceStats(entries, {
      countLeaveAsPresent: config.countLeaveAsPresent,
    });

    // Per-offering stats
    const byOff = new Map<number, AttendanceEntryInput[]>();
    for (const e of entries) {
      const arr = byOff.get(e.offeringId) ?? [];
      arr.push(e);
      byOff.set(e.offeringId, arr);
    }

    const perOfferingEvalInputs = [];
    const shortSubjects: ShortageStudentItemDTO["shortSubjects"] = [];
    const subjects: SubjectAttendance[] = [];
    const parts: SubjectParts[] = [];

    for (const [offId, offEntries] of byOff.entries()) {
      const offCourse = offCourseById.get(offId);
      const offStats = computeAttendanceStats(offEntries, {
        countLeaveAsPresent: config.countLeaveAsPresent,
      });
      const code = offCourse?.courseCode ?? `OFF-${offId}`;
      const title = offCourse?.courseTitle ?? "Subject";

      perOfferingEvalInputs.push({
        offeringId: offId,
        courseCode: code,
        courseTitle: title,
        theoryHoursHeld: offStats.theory.hoursHeld,
        theoryPercentage: offStats.theory.percentage,
        practicalHoursHeld: offStats.practical.hoursHeld,
        practicalPercentage: offStats.practical.percentage,
        overallPercentage: offStats.percentage,
      });

      const offElig = evaluateOfferingEligibility({
        theoryHoursHeld: offStats.theory.hoursHeld,
        theoryPercentage: offStats.theory.percentage,
        practicalHoursHeld: offStats.practical.hoursHeld,
        practicalPercentage: offStats.practical.percentage,
        minTheoryPct: config.minTheoryPct,
        minPracticalPct: config.minPracticalPct,
      });

      subjects.push(judgedSubject({ title, ...offStats }, config.lowAfterClasses));
      parts.push({ offeringId: offId, theory: offStats.theory, practical: offStats.practical });
      if (!offElig.eligible) {
        shortSubjects.push({
          offeringId: offId,
          courseCode: code,
          courseTitle: title,
          percentage: offStats.percentage,
          classesHeld: offStats.classesHeld,
          classesAttended: offStats.classesAttended,
        });
      }
    }

    const elig = evaluateEnrollmentEligibility({
      theoryPercentage: overallStats.theory.percentage,
      practicalPercentage: overallStats.practical.percentage,
      minTheoryPct: config.minTheoryPct,
      minPracticalPct: config.minPracticalPct,
      offerings: perOfferingEvalInputs,
    });

    if (elig.eligible && !filters?.includeAll) {
      continue;
    }

    const gInfo = guardianByStudent.get(enr.studentId);
    result.push({
      enrollmentId: enr.enrollmentId,
      studentId: enr.studentId,
      admissionNo: enr.admissionNo,
      rollNo: enr.rollNo,
      studentName: enr.studentName,
      batchId: enr.batchId,
      batchName: enr.batchName,
      programmeName: enr.programmeName,
      sectionId: enr.sectionId,
      sectionName: enr.sectionName,
      studentEmail: enr.studentEmail ?? enr.userEmail ?? null,
      userId: enr.userId,
      guardianName: gInfo?.name ?? null,
      guardianEmail: gInfo?.email ?? null,
      classesHeld: overallStats.classesHeld,
      classesAttended: overallStats.classesAttended,
      hoursHeld: overallStats.hoursHeld,
      hoursAttended: overallStats.hoursAttended,
      overallPercentage: overallStats.percentage,
      theoryPercentage: overallStats.theory.percentage,
      practicalPercentage: overallStats.practical.percentage,
      isEligible: elig.eligible,
      reasons: elig.reasons,
      shortSubjects,
      subjects,
      lowSubjects: lowSubjects(subjects, config).length,
      ...(filters?.withParts ? { parts } : {}),
    });
  }

  return {
    config,
    students: result,
  };
}

export type BatchAttendance = {
  batchId: number;
  batchName: string;
  courseName: string;
  students: number;
  /** Average of the students' percentages; null before the first class. */
  average: number | null;
  /** Students below the minimum in a subject. */
  low: number;
};

/** The running batches with how their students stand, from `getShortageList({ includeAll: true })`. */
export function summarizeBatches(students: readonly ShortageStudentItemDTO[]): BatchAttendance[] {
  const byBatch = new Map<number, ShortageStudentItemDTO[]>();
  for (const x of students) byBatch.set(x.batchId, [...(byBatch.get(x.batchId) ?? []), x]);
  return [...byBatch.values()].map((list) => {
    const pct = list.map((x) => x.overallPercentage).filter((v): v is number => v !== null);
    return {
      batchId: list[0].batchId,
      batchName: list[0].batchName,
      courseName: list[0].programmeName,
      students: list.length,
      average: pct.length > 0 ? Math.round((pct.reduce((a, b) => a + b, 0) / pct.length) * 10) / 10 : null,
      low: list.filter((x) => x.lowSubjects > 0).length,
    };
  });
}

/**
 * Loads active student attendance card + detailed subject/session breakdown for student self-service.
 */
export async function getStudentAttendanceDashboardData(userId: number) {
  const enr = await getStudentEnrollmentForUser(userId);
  return enr ? { summary: await getAttendanceSummary(enr.enrollmentId) } : null;
}

/**
 * Helper for ad-hoc session dropdown: lists active course offerings, batches, and sections.
 */
export async function listAttendanceFilterOptions() {
  const [years, batches, sections, offerings, staffList] = await Promise.all([
    db
      .select({
        ayId: academicYear.ayId,
        label: academicYear.label,
        isCurrent: academicYear.isCurrent,
      })
      .from(academicYear)
      .orderBy(desc(academicYear.isCurrent), desc(academicYear.ayId)),
    db
      .select({
        batchId: batch.batchId,
        name: batch.name,
        programmeId: batch.programmeId,
        programmeName: programme.name,
      })
      .from(batch)
      .innerJoin(programme, eq(batch.programmeId, programme.programmeId))
      .where(eq(batch.isActive, 1))
      .orderBy(asc(batch.name)),
    db
      .select({
        sectionId: section.sectionId,
        batchId: section.batchId,
        name: section.name,
      })
      .from(section)
      .where(eq(section.isActive, 1))
      .orderBy(asc(section.name)),
    db
      .select({
        offeringId: courseOffering.offeringId,
        ayId: courseOffering.ayId,
        batchId: courseOffering.batchId,
        batchName: batch.name,
        courseCode: course.code,
        courseTitle: course.title,
      })
      .from(courseOffering)
      .innerJoin(batch, eq(courseOffering.batchId, batch.batchId))
      .innerJoin(curriculumCourse, eq(courseOffering.ccId, curriculumCourse.ccId))
      .innerJoin(course, eq(curriculumCourse.courseId, course.courseId))
      .where(eq(courseOffering.isActive, 1))
      .orderBy(asc(batch.name), asc(course.code)),
    db
      .select({
        staffId: staff.staffId,
        fullName: staff.name,
        employeeCode: staff.employeeCode,
      })
      .from(staff)
      .where(eq(staff.status, "active"))
      .orderBy(asc(staff.name)),
  ]);

  const states = await getBatchStates();
  return {
    years,
    batches: await markPassedOut(batches),
    sections,
    offerings: offerings.map((o) => ({ ...o, isOpen: isOpenBatch(states.get(o.batchId)?.state) })),
    staffList,
  };
}
