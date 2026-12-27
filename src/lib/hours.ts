import { and, asc, eq, inArray, sql } from "drizzle-orm";

import { db } from "@/db";
import type { Db, Tx } from "@/db";
import {
  academicYear,
  attendanceRecord,
  attendanceSession,
  batch,
  course,
  courseOffering,
  curriculumCourse,
  curriculumHours,
  enrollment,
  programme,
  student,
  studentHours,
  userAccount,
} from "@/db/schema";
import { doesStatusCountAsPresent, isNotCounted, roundHours, withHospitalRule } from "@/lib/attendance-rules";
import { recordAudit } from "@/lib/audit";
import { isPendingMigration } from "@/lib/db-errors";
import {
  getClinicalAreaRowsForStudent,
  getClinicalHoursForEnrollments,
  listFirstDutyDays,
  listMissedDuty,
} from "@/lib/clinical";
import { clinicalComponentForCourse } from "@/lib/clinical-training-rules";
import {
  aggregateRawAttendanceHours,
  buildHoursReportModel,
  resolveHourComponentForSession,
  type AttendanceHourInput,
  type ClinicalPlaceholderRow,
  type HourComponentRef,
  type HoursReportTotals,
  type YearHoursReportDTO,
} from "@/lib/hours-rules";
import type { HourTally, MissedItem } from "@/lib/hours-sheet-rules";
import { getMaster, type MasterValueDTO } from "@/lib/masters";
import { formatTimeShort } from "@/lib/timetable-rules";
import { getSetting } from "@/lib/settings";

type DbExecutor = Db | Tx;

export type ClinicalHoursProvider = (
  studentId: number,
) => Promise<ClinicalPlaceholderRow[]> | ClinicalPlaceholderRow[];

let registeredClinicalHoursProvider: ClinicalHoursProvider | null = null;

/**
 * Extension hook for C16 (Clinical Training): allows C16 to inject hospital/ward
 * clinical area and internship hours directly into C9's final-year section & docbook.
 */
export function registerClinicalDocbookHoursProvider(
  provider: ClinicalHoursProvider,
): void {
  registeredClinicalHoursProvider = provider;
}

/**
 * Until database/36_c16_clinical_training.sql is applied the C16 tables or
 * columns are missing; hours then show without clinical duty instead of failing.
 */
async function withoutPendingClinical<T>(fn: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (!isPendingMigration(e)) throw e;
    console.warn("[hours] clinical training tables not migrated yet; skipping clinical duty hours");
    return fallback;
  }
}

/** Docbook clinical-area rows: a registered provider wins, else C16 postings. */
async function clinicalAreaRows(studentId: number): Promise<ClinicalPlaceholderRow[]> {
  if (registeredClinicalHoursProvider) return registeredClinicalHoursProvider(studentId);
  return withoutPendingClinical(() => getClinicalAreaRowsForStudent(studentId), []);
}

/** The part each of these subjects counts hospital duty under: clinical, or internship. */
async function loadDutyParts(ccIds: number[], parts: readonly HourComponentRef[]): Promise<Map<number, number>> {
  if (ccIds.length === 0) return new Map();
  const idOf = (code: string) => parts.find((c) => c.code.toLowerCase() === code)?.valueId ?? null;
  const needed = await db.select().from(curriculumHours).where(inArray(curriculumHours.ccId, ccIds));
  return new Map(
    ccIds.flatMap((ccId) => {
      const own = Object.fromEntries(needed.filter((x) => x.ccId === ccId).map((x) => [x.componentId, x.recommendedHours]));
      const componentId = clinicalComponentForCourse(own, idOf("clinical"), idOf("internship"));
      return componentId === null ? [] : [[ccId, componentId] as const];
    }),
  );
}

/** Hospital duty of these enrollments, each under the clinical (or internship) part of its subject. */
async function loadDutyTallies(enrollmentIds: number[], parts: readonly HourComponentRef[]): Promise<HourTally[]> {
  const duty = await withoutPendingClinical(() => getClinicalHoursForEnrollments(enrollmentIds), []);
  const partOf = await loadDutyParts([...new Set(duty.map((d) => d.ccId))], parts);
  return duty.flatMap((d) => {
    const componentId = partOf.get(d.ccId);
    if (componentId === undefined) return [];
    return [{ enrollmentId: d.enrollmentId, ccId: d.ccId, componentId, held: d.held, attended: d.hours, before: 0, reason: null }];
  });
}

type SyncConfig = Awaited<ReturnType<typeof getHoursSyncConfig>>;

/** Under which part a class counts, and whether its mark is one of being there; null: it doesn't count. */
function classMark(
  x: { sessionType: string | null; sessionTypeId: number | null; status: string; statusId: number | null },
  config: SyncConfig,
): { componentId: number; present: boolean; label: string } | null {
  const find = (list: readonly MasterValueDTO[], id: number | null, code: string | null) =>
    list.find((v) => v.valueId === id) ?? list.find((v) => v.code.toLowerCase() === (code ?? "").toLowerCase());
  const status = find(config.attendanceStatuses, x.statusId, x.status);
  const statusCode = status?.code ?? x.status;
  if (isNotCounted(statusCode, status?.extra)) return null;
  const type = find(config.sessionTypes, x.sessionTypeId, x.sessionType);
  const part = resolveHourComponentForSession({
    sessionTypeCode: type?.code ?? x.sessionType ?? "theory",
    sessionTypeExtra: type?.extra ?? null,
    hourComponents: config.hourComponents,
  });
  if (!part) return null;
  const present = doesStatusCountAsPresent({
    statusCode,
    statusExtra: status?.extra ?? null,
    countLeaveAsPresent: config.countLeaveAsPresent,
  });
  return { componentId: part.valueId, present, label: status?.label ?? x.status };
}

/** Classes of these enrollments, counted from the saved attendance as every percentage counts them. */
async function loadClassTallies(enrollmentIds: number[], config: SyncConfig): Promise<HourTally[]> {
  const rows = await db
    .select({
      enrollmentId: attendanceRecord.enrollmentId,
      ccId: courseOffering.ccId,
      sessionType: attendanceSession.sessionType,
      sessionTypeId: attendanceSession.sessionTypeId,
      status: attendanceRecord.status,
      statusId: attendanceRecord.statusId,
      hours: sql<string>`sum(${attendanceSession.durationHours})`,
    })
    .from(attendanceRecord)
    .innerJoin(attendanceSession, eq(attendanceRecord.sessionId, attendanceSession.sessionId))
    .innerJoin(courseOffering, eq(attendanceSession.offeringId, courseOffering.offeringId))
    .where(and(inArray(attendanceRecord.enrollmentId, enrollmentIds), eq(attendanceSession.isActive, 1)))
    .groupBy(
      attendanceRecord.enrollmentId,
      courseOffering.ccId,
      attendanceSession.sessionType,
      attendanceSession.sessionTypeId,
      attendanceRecord.status,
      attendanceRecord.statusId,
    );
  return rows.flatMap((x) => {
    const mark = classMark(x, config);
    const hours = Math.max(0, Number(x.hours) || 0);
    if (!mark || hours === 0) return [];
    return [
      {
        enrollmentId: x.enrollmentId,
        ccId: x.ccId,
        componentId: mark.componentId,
        held: hours,
        attended: mark.present ? hours : 0,
        before: 0,
        reason: null,
      },
    ];
  });
}

/** Every class and day of hospital duty behind the missed hours of `loadHourTallies`, the latest first. */
export async function listMissedHours(enrollmentIds: number[]): Promise<MissedItem[]> {
  if (enrollmentIds.length === 0) return [];
  const [config, rows, duty] = await Promise.all([
    getHoursSyncConfig(),
    db
      .select({
        enrollmentId: attendanceRecord.enrollmentId,
        ccId: courseOffering.ccId,
        date: sql<string>`date_format(${attendanceSession.sessionDate}, '%Y-%m-%d')`,
        startTime: attendanceSession.startTime,
        endTime: attendanceSession.endTime,
        sessionType: attendanceSession.sessionType,
        sessionTypeId: attendanceSession.sessionTypeId,
        status: attendanceRecord.status,
        statusId: attendanceRecord.statusId,
        hours: attendanceSession.durationHours,
      })
      .from(attendanceRecord)
      .innerJoin(attendanceSession, eq(attendanceRecord.sessionId, attendanceSession.sessionId))
      .innerJoin(courseOffering, eq(attendanceSession.offeringId, courseOffering.offeringId))
      .where(and(inArray(attendanceRecord.enrollmentId, enrollmentIds), eq(attendanceSession.isActive, 1))),
    withoutPendingClinical(() => listMissedDuty(enrollmentIds), []),
  ]);
  const partOf = await loadDutyParts([...new Set(duty.map((d) => d.ccId))], config.hourComponents);
  const classes = rows.flatMap((x) => {
    const mark = classMark(x, config);
    const hours = Math.max(0, Number(x.hours) || 0);
    if (!mark || mark.present || hours === 0) return [];
    const time = x.startTime ? [x.startTime, x.endTime].flatMap((y) => (y ? [formatTimeShort(y)] : [])).join("–") : null;
    return [{ enrollmentId: x.enrollmentId, ccId: x.ccId, componentId: mark.componentId, date: x.date, time, place: null, status: mark.label, hours }];
  });
  const days = duty.flatMap((d) => {
    const componentId = partOf.get(d.ccId);
    return componentId === undefined || d.hours === 0 ? [] : [{ ...d, componentId, time: null }];
  });
  return [...classes, ...days].sort((a, b) => b.date.localeCompare(a.date) || (b.time ?? "").localeCompare(a.time ?? ""));
}

/** From which day the ERP counts hours of these enrollments by itself, by subject and part. */
export async function listCountedSince(enrollmentIds: number[]): Promise<Array<{ ccId: number; componentId: number; date: string }>> {
  if (enrollmentIds.length === 0) return [];
  const [config, rows, duty] = await Promise.all([
    getHoursSyncConfig(),
    db
      .select({
        ccId: courseOffering.ccId,
        date: sql<string>`date_format(min(${attendanceSession.sessionDate}), '%Y-%m-%d')`,
        sessionType: attendanceSession.sessionType,
        sessionTypeId: attendanceSession.sessionTypeId,
        status: attendanceRecord.status,
        statusId: attendanceRecord.statusId,
      })
      .from(attendanceRecord)
      .innerJoin(attendanceSession, eq(attendanceRecord.sessionId, attendanceSession.sessionId))
      .innerJoin(courseOffering, eq(attendanceSession.offeringId, courseOffering.offeringId))
      .where(and(inArray(attendanceRecord.enrollmentId, enrollmentIds), eq(attendanceSession.isActive, 1)))
      .groupBy(
        courseOffering.ccId,
        attendanceSession.sessionType,
        attendanceSession.sessionTypeId,
        attendanceRecord.status,
        attendanceRecord.statusId,
      ),
    withoutPendingClinical(() => listFirstDutyDays(enrollmentIds), []),
  ]);
  const partOf = await loadDutyParts(duty.map((d) => d.ccId), config.hourComponents);
  const all = [
    ...rows.map((x) => ({ ccId: x.ccId, componentId: classMark(x, config)?.componentId, date: x.date })),
    ...duty.map((x) => ({ ccId: x.ccId, componentId: partOf.get(x.ccId), date: x.date })),
  ];
  const first = new Map<string, { ccId: number; componentId: number; date: string }>();
  for (const { ccId, componentId, date } of all) {
    if (componentId === undefined) continue;
    const own = first.get(`${ccId}:${componentId}`);
    if (!own || date < own.date) first.set(`${ccId}:${componentId}`, { ccId, componentId, date });
  }
  return [...first.values()];
}

/** Who typed in the old hours of these enrollments, when and from where. */
export async function listOldHoursEntered(enrollmentIds: number[]) {
  if (enrollmentIds.length === 0) return [];
  return db
    .select({
      enrollmentId: studentHours.enrollmentId,
      ccId: studentHours.ccId,
      componentId: studentHours.componentId,
      reason: studentHours.reasonForManual,
      by: userAccount.username,
      on: sql<string>`date_format(${studentHours.updatedAt}, '%Y-%m-%d')`,
    })
    .from(studentHours)
    .leftJoin(userAccount, eq(userAccount.userId, studentHours.updatedBy))
    .where(and(inArray(studentHours.enrollmentId, enrollmentIds), eq(studentHours.source, "manual")));
}

/** Hours typed in by hand: from before the college used the ERP. */
async function loadOldHours(enrollmentIds: number[]): Promise<HourTally[]> {
  const rows = await db
    .select()
    .from(studentHours)
    .where(and(inArray(studentHours.enrollmentId, enrollmentIds), eq(studentHours.source, "manual")));
  return rows.map((x) => ({
    enrollmentId: x.enrollmentId,
    ccId: x.ccId,
    componentId: x.componentId,
    held: 0,
    attended: 0,
    before: Number(x.obtainedHours) || 0,
    reason: x.reasonForManual,
  }));
}

/** All hours of these enrollments: classes, hospital duty and those from before the ERP, one row for each source. */
export async function loadHourTallies(enrollmentIds: number[]): Promise<{ parts: HourComponentRef[]; tallies: HourTally[] }> {
  const config = await getHoursSyncConfig();
  if (enrollmentIds.length === 0) return { parts: config.hourComponents, tallies: [] };
  const lists = await Promise.all([
    loadClassTallies(enrollmentIds, config),
    loadDutyTallies(enrollmentIds, config.hourComponents),
    loadOldHours(enrollmentIds),
  ]);
  return { parts: config.hourComponents, tallies: lists.flat() };
}

async function getHoursSyncConfig(): Promise<{
  hourComponents: HourComponentRef[];
  sessionTypes: MasterValueDTO[];
  attendanceStatuses: MasterValueDTO[];
  countLeaveAsPresent: boolean;
}> {
  const [rawHourComponents, sessionTypes, statuses, countLeaveAsPresent, countHospital] =
    await Promise.all([
      getMaster("hour_component"),
      getMaster("attendance_session_type", { includeInactive: true }),
      getMaster("attendance_status", { includeInactive: true }),
      getSetting<boolean>("attendance.count_leave_as_present", false),
      getSetting<boolean>("attendance.count_hospital_duty", false),
    ]);

  return {
    hourComponents: rawHourComponents.map((h) => ({
      valueId: h.valueId,
      code: h.code,
      label: h.label,
      sortOrder: h.sortOrder,
    })),
    sessionTypes,
    attendanceStatuses: withHospitalRule(statuses, countHospital === true),
    countLeaveAsPresent: Boolean(countLeaveAsPresent),
  };
}

/**
 * Idempotently recalculates `student_hours` rows from raw active `attendance_session` + `attendance_record`
 * for the specified enrollmentIds and/or curriculum course (`ccId`).
 * Rows typed in by hand (`source = 'manual'`) hold only the hours from before the ERP and are
 * never touched; `loadHourTallies` adds the classes to them.
 */
export async function recomputeStudentHoursFromSessions(
  params: {
    enrollmentIds?: number[];
    ccId?: number;
    offeringId?: number;
    actorUserId?: number | null;
  },
  txOrDb?: DbExecutor,
): Promise<{ rowsUpdated: number }> {
  const exec = txOrDb ?? db;
  const config = await getHoursSyncConfig();

  if (config.hourComponents.length === 0) {
    return { rowsUpdated: 0 };
  }

  let resolvedCcId = params.ccId;
  if (resolvedCcId == null && params.offeringId != null) {
    const offRow = await exec
      .select({ ccId: courseOffering.ccId })
      .from(courseOffering)
      .where(eq(courseOffering.offeringId, params.offeringId))
      .limit(1);
    resolvedCcId = offRow[0]?.ccId;
  }

  if (params.enrollmentIds && params.enrollmentIds.length === 0) {
    return { rowsUpdated: 0 };
  }

  const sessionConds = [eq(attendanceSession.isActive, 1)];
  if (resolvedCcId != null) {
    sessionConds.push(eq(courseOffering.ccId, resolvedCcId));
  }
  if (params.enrollmentIds && params.enrollmentIds.length > 0) {
    sessionConds.push(inArray(attendanceRecord.enrollmentId, params.enrollmentIds));
  }

  const existingWhere = [];
  if (resolvedCcId != null) {
    existingWhere.push(eq(studentHours.ccId, resolvedCcId));
  }
  if (params.enrollmentIds && params.enrollmentIds.length > 0) {
    existingWhere.push(inArray(studentHours.enrollmentId, params.enrollmentIds));
  }

  const [rawRecords, existingRows] = await Promise.all([
    exec
      .select({
        enrollmentId: attendanceRecord.enrollmentId,
        ccId: courseOffering.ccId,
        sessionId: attendanceSession.sessionId,
        durationHours: attendanceSession.durationHours,
        sessionType: attendanceSession.sessionType,
        sessionTypeId: attendanceSession.sessionTypeId,
        status: attendanceRecord.status,
        statusId: attendanceRecord.statusId,
      })
      .from(attendanceRecord)
      .innerJoin(
        attendanceSession,
        eq(attendanceRecord.sessionId, attendanceSession.sessionId),
      )
      .innerJoin(
        courseOffering,
        eq(attendanceSession.offeringId, courseOffering.offeringId),
      )
      .where(and(...sessionConds)),
    existingWhere.length > 0
      ? exec
          .select()
          .from(studentHours)
          .where(and(...existingWhere))
      : exec.select().from(studentHours),
  ]);

  const statusById = new Map(config.attendanceStatuses.map((s) => [s.valueId, s]));
  const statusByCode = new Map(
    config.attendanceStatuses.map((s) => [s.code.toLowerCase(), s]),
  );
  const typeById = new Map(config.sessionTypes.map((t) => [t.valueId, t]));
  const typeByCode = new Map(
    config.sessionTypes.map((t) => [t.code.toLowerCase(), t]),
  );

  const hourInputs: AttendanceHourInput[] = rawRecords.map((r) => {
    const stMaster =
      (r.statusId != null ? statusById.get(r.statusId) : undefined) ??
      statusByCode.get(r.status.toLowerCase());
    const typeMaster =
      (r.sessionTypeId != null ? typeById.get(r.sessionTypeId) : undefined) ??
      (r.sessionType ? typeByCode.get(r.sessionType.toLowerCase()) : undefined);

    return {
      enrollmentId: r.enrollmentId,
      ccId: r.ccId,
      sessionId: r.sessionId,
      durationHours: Number(r.durationHours) || 0,
      sessionTypeCode: typeMaster?.code ?? r.sessionType ?? "theory",
      sessionTypeExtra: typeMaster?.extra ?? null,
      statusCode: stMaster?.code ?? r.status,
      statusExtra: stMaster?.extra ?? null,
    };
  });

  const aggregated = aggregateRawAttendanceHours(hourInputs, {
    hourComponents: config.hourComponents,
    countLeaveAsPresent: config.countLeaveAsPresent,
  });

  const existingMap = new Map(
    existingRows.map((row) => [
      `${row.enrollmentId}:${row.ccId}:${row.componentId}`,
      row,
    ]),
  );

  let rowsUpdated = 0;

  // 1. Upsert all computed positive hours from attendance
  for (const [key, item] of aggregated.entries()) {
    const existing = existingMap.get(key);
    if (existing?.source === "manual") continue;

    await exec
      .insert(studentHours)
      .values({
        enrollmentId: item.enrollmentId,
        ccId: item.ccId,
        componentId: item.componentId,
        obtainedHours: item.hours.toFixed(2),
        source: "attendance",
        reasonForManual: null,
        updatedBy: params.actorUserId ?? null,
      })
      .onDuplicateKeyUpdate({
        set: {
          obtainedHours: item.hours.toFixed(2),
          source: "attendance",
          reasonForManual: null,
          updatedBy: params.actorUserId ?? null,
        },
      });
    rowsUpdated += 1;
  }

  // 2. If any existing `source = 'attendance'` row no longer has attended attendance records (e.g. corrected to absent / archived session),
  // reset its obtainedHours cleanly back to 0.00.
  for (const [key, existing] of existingMap.entries()) {
    if (aggregated.has(key)) continue;
    if (existing.source === "manual") continue;
    if (Number(existing.obtainedHours) !== 0) {
      await exec
        .update(studentHours)
        .set({
          obtainedHours: "0.00",
          source: "attendance",
          reasonForManual: null,
          updatedBy: params.actorUserId ?? null,
        })
        .where(eq(studentHours.id, existing.id));
      rowsUpdated += 1;
    }
  }

  return { rowsUpdated };
}

/**
 * Convenience hook called automatically inside C8's `saveAttendanceRecords` and
 * session deactivation transaction so attended hours update idempotently in real time.
 */
export async function syncStudentHoursForOfferingAttendance(
  params: {
    offeringId: number;
    enrollmentIds: number[];
    actorUserId?: number | null;
  },
  tx: Tx,
): Promise<{ rowsUpdated: number }> {
  const res = await recomputeStudentHoursFromSessions(
    {
      offeringId: params.offeringId,
      enrollmentIds: params.enrollmentIds,
      actorUserId: params.actorUserId ?? null,
    },
    tx,
  );
  return { rowsUpdated: res.rowsUpdated };
}

export type OldHoursEntry = {
  enrollmentId: number;
  ccId: number;
  componentId: number;
  /** 0 takes them away. */
  hours: number;
  /** What the page showed; somebody else may have changed them since. */
  was?: number;
};

export const OLD_HOURS_CHANGED = "Somebody else changed these hours meanwhile. Open the page again.";

/**
 * Saves hours from before the ERP. They are kept apart (`source = 'manual'`) and only added
 * to what is counted from classes and hospital duty. Every change is logged with the reason.
 */
export async function saveOldHours(
  p: { entries: readonly OldHoursEntry[]; reason: string; actorUserId: number | null },
  tx: Tx,
): Promise<{ changed: number }> {
  const reason = p.reason.trim();
  if (reason.length < 3) throw new Error("Write the reason.");
  let changed = 0;
  for (const x of p.entries) {
    if (!Number.isFinite(x.hours) || x.hours < 0) throw new Error("Hours must be zero or more.");
    const hours = roundHours(x.hours);
    const own = and(eq(studentHours.enrollmentId, x.enrollmentId), eq(studentHours.ccId, x.ccId), eq(studentHours.componentId, x.componentId));
    const [row] = await tx.select().from(studentHours).where(own).for("update");
    const before = row?.source === "manual" ? Number(row.obtainedHours) || 0 : 0;
    if (x.was !== undefined && roundHours(x.was) !== roundHours(before)) throw new Error(OLD_HOURS_CHANGED);
    if (roundHours(before) === hours) continue;
    const saved = { obtainedHours: hours.toFixed(2), source: "manual" as const, reasonForManual: reason, updatedBy: p.actorUserId };
    let id = row?.id;
    if (row) await tx.update(studentHours).set(saved).where(eq(studentHours.id, row.id));
    else {
      const [res] = await tx
        .insert(studentHours)
        .values({ enrollmentId: x.enrollmentId, ccId: x.ccId, componentId: x.componentId, ...saved });
      id = Number(res.insertId);
    }
    if (hours === 0) {
      // Nothing typed any more: the row belongs to the attendance again.
      await tx.update(studentHours).set({ obtainedHours: "0.00", source: "attendance", reasonForManual: null }).where(eq(studentHours.id, id!));
      await recomputeStudentHoursFromSessions({ enrollmentIds: [x.enrollmentId], ccId: x.ccId, actorUserId: p.actorUserId }, tx);
    }
    await recordAudit(
      {
        userId: p.actorUserId,
        action: "hours.old.save",
        entityName: "student_hours",
        entityId: id!,
        oldValue: { enrollmentId: x.enrollmentId, ccId: x.ccId, componentId: x.componentId, hours: before },
        newValue: { enrollmentId: x.enrollmentId, ccId: x.ccId, componentId: x.componentId, hours, reason },
      },
      tx,
    );
    changed += 1;
  }
  return { changed };
}

export type StudentHoursReportDTO = {
  studentId: number;
  studentName: string;
  admissionNo: string;
  councilEnrollmentNo: string | null;
  programmeId: number | null;
  programmeName: string | null;
  durationYears: number;
  focusedEnrollmentId: number | null;
  hourComponents: HourComponentRef[];
  years: YearHoursReportDTO[];
  grandTotals: HoursReportTotals;
};

/**
 * Exported service function (for C9 UI, Docbook Part 5, and downstream chunks):
 * Accepts `enrollmentId`, `studentId`, or `{ studentId?, enrollmentId? }` and returns
 * year-grouped subjects with Recommended, Obtained (attendance/manual), Shortfall, Year Totals,
 * Grand Total, and Final-Year Clinical Area & Internship placeholder/C16 entries.
 */
export async function getHoursReport(
  target: number | { studentId?: number; enrollmentId?: number },
  options?: { mode?: "auto" | "student" | "enrollment"; enrollmentOnly?: boolean },
): Promise<StudentHoursReportDTO | null> {
  let resolvedStudentId: number | null = null;
  let focusedEnrollmentId: number | null = null;

  if (typeof target === "object") {
    if (target.enrollmentId != null) {
      focusedEnrollmentId = target.enrollmentId;
      const enrRow = await db
        .select({ studentId: enrollment.studentId })
        .from(enrollment)
        .where(eq(enrollment.enrollmentId, target.enrollmentId))
        .limit(1);
      if (enrRow.length === 0) return null;
      resolvedStudentId = enrRow[0].studentId;
    } else if (target.studentId != null) {
      resolvedStudentId = target.studentId;
    }
  } else {
    const mode = options?.mode ?? "auto";
    if (mode === "student") {
      resolvedStudentId = target;
    } else if (mode === "enrollment") {
      focusedEnrollmentId = target;
      const enrRow = await db
        .select({ studentId: enrollment.studentId })
        .from(enrollment)
        .where(eq(enrollment.enrollmentId, target))
        .limit(1);
      if (enrRow.length === 0) return null;
      resolvedStudentId = enrRow[0].studentId;
    } else {
      // Auto resolve: check enrollmentId first, fall back to studentId
      const enrRow = await db
        .select({ studentId: enrollment.studentId })
        .from(enrollment)
        .where(eq(enrollment.enrollmentId, target))
        .limit(1);
      if (enrRow.length > 0) {
        focusedEnrollmentId = target;
        resolvedStudentId = enrRow[0].studentId;
      } else {
        resolvedStudentId = target;
      }
    }
  }

  if (!resolvedStudentId) return null;

  const studentRows = await db
    .select({
      studentId: student.studentId,
      name: student.name,
      admissionNo: student.admissionNo,
      councilEnrollmentNo: student.councilEnrollmentNo,
    })
    .from(student)
    .where(eq(student.studentId, resolvedStudentId))
    .limit(1);

  if (studentRows.length === 0) return null;
  const st = studentRows[0];

  const [rawHourComponents, enrRows] = await Promise.all([
    getMaster("hour_component"),
    db
      .select({
        enrollmentId: enrollment.enrollmentId,
        yearNo: enrollment.yearNo,
        batchId: enrollment.batchId,
        batchName: batch.name,
        ayId: enrollment.ayId,
        ayLabel: academicYear.label,
        rollNo: enrollment.rollNo,
        programmeId: programme.programmeId,
        programmeName: programme.name,
        durationYears: programme.durationYears,
      })
      .from(enrollment)
      .innerJoin(batch, eq(enrollment.batchId, batch.batchId))
      .innerJoin(programme, eq(batch.programmeId, programme.programmeId))
      .innerJoin(academicYear, eq(enrollment.ayId, academicYear.ayId))
      .where(
        and(
          eq(enrollment.studentId, resolvedStudentId),
          ...(options?.enrollmentOnly && focusedEnrollmentId != null
            ? [eq(enrollment.enrollmentId, focusedEnrollmentId)]
            : []),
        ),
      )
      .orderBy(asc(enrollment.yearNo), asc(enrollment.enrollmentId)),
  ]);

  const hourComponents: HourComponentRef[] = rawHourComponents.map((h) => ({
    valueId: h.valueId,
    code: h.code,
    label: h.label,
    sortOrder: h.sortOrder,
  }));

  const primaryProg = enrRows[enrRows.length - 1] ?? enrRows[0] ?? null;
  const programmeId = primaryProg?.programmeId ?? null;
  const durationYears = primaryProg?.durationYears ?? 1;

  const ccRows = programmeId
    ? await db
        .select({
          ccId: curriculumCourse.ccId,
          courseId: course.courseId,
          courseCode: course.code,
          courseTitle: course.title,
          yearNo: curriculumCourse.yearNo,
          semesterNo: curriculumCourse.semesterNo,
          isElective: curriculumCourse.isElective,
          sortOrder: curriculumCourse.sortOrder,
        })
        .from(curriculumCourse)
        .innerJoin(course, eq(curriculumCourse.courseId, course.courseId))
        .where(
          and(
            eq(curriculumCourse.programmeId, programmeId),
            eq(curriculumCourse.isActive, 1),
            ...(options?.enrollmentOnly && enrRows.length === 1
              ? [eq(curriculumCourse.yearNo, enrRows[0].yearNo)]
              : []),
          ),
        )
        .orderBy(
          asc(curriculumCourse.yearNo),
          asc(curriculumCourse.sortOrder),
          asc(course.code),
        )
    : [];

  const ccIds = ccRows.map((c) => c.ccId);
  const enrIds = enrRows.map((e) => e.enrollmentId);

  const [currHoursRows, { tallies }, clinicalRows] = await Promise.all([
    ccIds.length > 0
      ? db
          .select()
          .from(curriculumHours)
          .where(inArray(curriculumHours.ccId, ccIds))
      : Promise.resolve([]),
    loadHourTallies(enrIds),
    clinicalAreaRows(resolvedStudentId),
  ]);

  const recByCc = new Map<number, Record<number, number>>();
  for (const ch of currHoursRows) {
    const map = recByCc.get(ch.ccId) ?? {};
    map[ch.componentId] = ch.recommendedHours;
    recByCc.set(ch.ccId, map);
  }

  const model = buildHoursReportModel({
    durationYears,
    hourComponents,
    courses: ccRows.map((c) => ({
      ccId: c.ccId,
      courseId: c.courseId,
      courseCode: c.courseCode,
      courseTitle: c.courseTitle,
      yearNo: c.yearNo,
      semesterNo: c.semesterNo ?? null,
      isElective: c.isElective === 1,
      sortOrder: c.sortOrder,
      recommendedByComponentId: recByCc.get(c.ccId) ?? {},
    })),
    enrollments: enrRows.map((e) => ({
      enrollmentId: e.enrollmentId,
      yearNo: e.yearNo,
      batchId: e.batchId,
      batchName: e.batchName,
      ayId: e.ayId,
      ayLabel: e.ayLabel,
      rollNo: e.rollNo,
    })),
    studentHours: tallies.map((x) => ({
      enrollmentId: x.enrollmentId,
      ccId: x.ccId,
      componentId: x.componentId,
      obtainedHours: x.attended + x.before,
      source: x.before > 0 ? "manual" : "attendance",
      reasonForManual: x.reason,
    })),
    clinicalRows,
  });

  return {
    studentId: st.studentId,
    studentName: st.name,
    admissionNo: st.admissionNo,
    councilEnrollmentNo: st.councilEnrollmentNo,
    programmeId,
    programmeName: primaryProg?.programmeName ?? null,
    durationYears,
    focusedEnrollmentId,
    hourComponents,
    years: model.years,
    grandTotals: model.grandTotals,
  };
}
