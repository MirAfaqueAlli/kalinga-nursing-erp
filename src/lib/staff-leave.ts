import { and, asc, desc, eq, gte, inArray, lte, ne } from "drizzle-orm";

import { db, type Tx } from "@/db";
import {
  academicYear,
  clinicalArea,
  clinicalRotation,
  courseOffering,
  examSchedule,
  hospital,
  invigilationDuty,
  leaveEntitlement,
  leaveType,
  permission,
  role,
  rolePermission,
  staff,
  staffLeave,
  timetableSlot,
  userRole,
} from "@/db/schema";
import { getHalfDaySplitTime } from "@/lib/academics";
import { recordAudit } from "@/lib/audit";
import { offFor } from "@/lib/academic-calendar-rules";
import { listOffSpans } from "@/lib/days-off";
import { loadClassStops } from "@/lib/duty-days";
import { whyStopped } from "@/lib/duty-days-rules";
import { leaveTypesSkippingHolidays, rangesOverlap } from "@/lib/leave-rules";
import { getSetting } from "@/lib/settings";
import {
  effectiveValidity,
  getIsoDayOfWeek,
  isDateWithinValidity,
  leaveCoversClass,
  listIsoDatesBetween,
} from "@/lib/timetable-rules";

export const SKIP_HOLIDAYS_SETTING = "leave.skip_holidays_types";

/** Leave types whose days don't count Sundays and holidays. */
export async function getTypesSkippingHolidays(): Promise<Set<number>> {
  const [raw, types] = await Promise.all([
    getSetting<unknown>(SKIP_HOLIDAYS_SETTING, null),
    db.select({ leaveTypeId: leaveType.leaveTypeId, name: leaveType.name }).from(leaveType),
  ]);
  return leaveTypesSkippingHolidays(raw, types);
}

/** The academic year a date falls in (the latest one if years overlap). */
export async function academicYearOn(date: string) {
  const [ay] = await db
    .select()
    .from(academicYear)
    .where(and(lte(academicYear.startDate, date), gte(academicYear.endDate, date)))
    .orderBy(desc(academicYear.isCurrent), desc(academicYear.startDate))
    .limit(1);
  return ay ?? null;
}

/**
 * Logins that approve everyone's leave as Principal (not the admin login).
 * Nobody above them has a login, so the admin decides theirs and writes down
 * what the Chairman said.
 */
export async function listPrincipalUserIds(): Promise<Set<number>> {
  const rows = await db
    .selectDistinct({ userId: userRole.userId })
    .from(userRole)
    .innerJoin(role, eq(userRole.roleId, role.roleId))
    .innerJoin(rolePermission, eq(rolePermission.roleId, role.roleId))
    .innerJoin(permission, eq(permission.permissionId, rolePermission.permissionId))
    .where(
      and(eq(permission.code, "staff.leave.approve_principal"), eq(role.isActive, 1), eq(role.isSuper, 0)),
    );
  return new Set(rows.map((r) => r.userId));
}

type LeaveSpan = {
  leaveId: number;
  staffId: number;
  fromDate: string;
  toDate: string;
  halfDay: boolean;
  halfDaySlot: string | null;
};

/** What a leave leaves uncovered, to look at before approving it. */
export type LeaveImpact = {
  classes: number;
  examDuties: string[];
  clinical: Array<{ rotationId: number; label: string }>;
  /** Others already on approved leave in those days. */
  alsoAway: string[];
};

export async function loadLeaveImpact(leaves: LeaveSpan[]): Promise<Map<number, LeaveImpact>> {
  const out = new Map<number, LeaveImpact>();
  if (leaves.length === 0) return out;
  const staffIds = [...new Set(leaves.map((l) => l.staffId))];
  const from = leaves.reduce((m, l) => (l.fromDate < m ? l.fromDate : m), leaves[0].fromDate);
  const to = leaves.reduce((m, l) => (l.toDate > m ? l.toDate : m), leaves[0].toDate);

  const [slots, duties, rotations, others, off, stops, split] = await Promise.all([
    db
      .select({
        staffId: timetableSlot.staffId,
        batchId: courseOffering.batchId,
        sectionId: timetableSlot.sectionId,
        dayOfWeek: timetableSlot.dayOfWeek,
        startTime: timetableSlot.startTime,
        endTime: timetableSlot.endTime,
        validFrom: timetableSlot.validFrom,
        validTo: timetableSlot.validTo,
        ayStart: academicYear.startDate,
        ayEnd: academicYear.endDate,
      })
      .from(timetableSlot)
      .innerJoin(courseOffering, eq(timetableSlot.offeringId, courseOffering.offeringId))
      .innerJoin(academicYear, eq(courseOffering.ayId, academicYear.ayId))
      .where(
        and(
          inArray(timetableSlot.staffId, staffIds),
          eq(timetableSlot.isActive, 1),
          eq(courseOffering.isActive, 1),
        ),
      ),
    db
      .select({ staffId: invigilationDuty.staffId, examDate: examSchedule.examDate })
      .from(invigilationDuty)
      .innerJoin(examSchedule, eq(invigilationDuty.scheduleId, examSchedule.scheduleId))
      .where(
        and(
          inArray(invigilationDuty.staffId, staffIds),
          eq(invigilationDuty.isActive, 1),
          eq(examSchedule.isActive, 1),
          gte(examSchedule.examDate, from),
          lte(examSchedule.examDate, to),
        ),
      )
      .orderBy(asc(examSchedule.examDate)),
    db
      .select({
        rotationId: clinicalRotation.rotationId,
        staffId: clinicalRotation.supervisorStaffId,
        startDate: clinicalRotation.startDate,
        endDate: clinicalRotation.endDate,
        areaName: clinicalArea.name,
        hospitalName: hospital.name,
      })
      .from(clinicalRotation)
      .innerJoin(clinicalArea, eq(clinicalRotation.areaId, clinicalArea.areaId))
      .innerJoin(hospital, eq(clinicalArea.hospitalId, hospital.hospitalId))
      .where(
        and(
          inArray(clinicalRotation.supervisorStaffId, staffIds),
          eq(clinicalRotation.status, "active"),
          lte(clinicalRotation.startDate, to),
          gte(clinicalRotation.endDate, from),
        ),
      )
      .orderBy(asc(clinicalRotation.startDate)),
    db
      .select({
        staffId: staffLeave.staffId,
        name: staff.name,
        fromDate: staffLeave.fromDate,
        toDate: staffLeave.toDate,
      })
      .from(staffLeave)
      .innerJoin(staff, eq(staffLeave.staffId, staff.staffId))
      .where(and(eq(staffLeave.status, "approved"), lte(staffLeave.fromDate, to), gte(staffLeave.toDate, from)))
      .orderBy(asc(staff.name)),
    listOffSpans(from, to),
    loadClassStops({ from, to }),
    getHalfDaySplitTime(),
  ]);

  for (const l of leaves) {
    const mine = slots.filter((s) => s.staffId === l.staffId && leaveCoversClass(l, s.startTime, s.endTime, split));
    let classes = 0;
    if (mine.length > 0) {
      for (const d of listIsoDatesBetween(l.fromDate, l.toDate)) {
        const dow = getIsoDayOfWeek(d);
        classes += mine.filter((s) => {
          if (s.dayOfWeek !== dow || offFor(off, d, s.batchId) || whyStopped(stops, d, s)) return false;
          const v = effectiveValidity(s.validFrom, s.validTo, s.ayStart, s.ayEnd);
          return isDateWithinValidity(d, v.validFrom, v.validTo);
        }).length;
      }
    }
    out.set(l.leaveId, {
      classes,
      examDuties: duties
        .filter((d) => d.staffId === l.staffId && d.examDate && d.examDate >= l.fromDate && d.examDate <= l.toDate)
        .map((d) => d.examDate!),
      clinical: rotations
        .filter((x) => x.staffId === l.staffId && rangesOverlap(x.startDate, x.endDate, l.fromDate, l.toDate))
        .map((x) => ({ rotationId: x.rotationId, label: `${x.areaName}, ${x.hospitalName}` })),
      alsoAway: [
        ...new Set(
          others
            .filter((o) => o.staffId !== l.staffId && rangesOverlap(o.fromDate, o.toDate, l.fromDate, l.toDate))
            .map((o) => o.name),
        ),
      ],
    });
  }
  return out;
}

/** Approved leave of these people touching the dates, e.g. of clinical supervisors. */
export async function listApprovedLeave(staffIds: number[], from: string, to: string) {
  const ids = [...new Set(staffIds)];
  if (ids.length === 0) return [];
  return db
    .select({ staffId: staffLeave.staffId, fromDate: staffLeave.fromDate, toDate: staffLeave.toDate })
    .from(staffLeave)
    .where(
      and(
        inArray(staffLeave.staffId, ids),
        eq(staffLeave.status, "approved"),
        lte(staffLeave.fromDate, to),
        gte(staffLeave.toDate, from),
      ),
    )
    .orderBy(asc(staffLeave.fromDate));
}

/** Other requests of the same person that still count, for the overlap and balance checks. */
export function listOwnLeave(staffId: number, runner: Pick<Tx, "select"> = db) {
  return runner
    .select({
      leaveId: staffLeave.leaveId,
      leaveTypeId: staffLeave.leaveTypeId,
      ayId: staffLeave.ayId,
      fromDate: staffLeave.fromDate,
      toDate: staffLeave.toDate,
      days: staffLeave.days,
      status: staffLeave.status,
    })
    .from(staffLeave)
    .where(and(eq(staffLeave.staffId, staffId), ne(staffLeave.status, "cancelled")));
}

/**
 * Gives a new designation another one's leave rules, for the years still
 * running or to come. Returns how many rules were copied.
 */
export async function copyStaffLeaveRules(
  p: { fromDesignationId: number; toDesignationId: number; today: string; actorUserId: number },
  tx: Tx,
): Promise<number> {
  const rules = await tx
    .select({ rule: leaveEntitlement })
    .from(leaveEntitlement)
    .innerJoin(academicYear, eq(leaveEntitlement.ayId, academicYear.ayId))
    .innerJoin(leaveType, eq(leaveEntitlement.leaveTypeId, leaveType.leaveTypeId))
    .where(
      and(
        eq(leaveEntitlement.designationId, p.fromDesignationId),
        eq(leaveEntitlement.isActive, 1),
        eq(leaveType.isActive, 1),
        gte(academicYear.endDate, p.today),
      ),
    );
  for (const { rule } of rules) {
    const values = {
      ayId: rule.ayId,
      designationId: p.toDesignationId,
      leaveTypeId: rule.leaveTypeId,
      programmeId: null,
      yearNo: null,
      allowedDays: rule.allowedDays,
      carryForwardDays: rule.carryForwardDays,
      maxConsecutiveDays: rule.maxConsecutiveDays,
      minNoticeDays: rule.minNoticeDays,
      requiresDocument: rule.requiresDocument,
      halfDayAllowed: rule.halfDayAllowed,
      allowExceed: rule.allowExceed,
      isActive: 1,
    };
    const [res] = await tx.insert(leaveEntitlement).values({ ...values, createdBy: p.actorUserId });
    await recordAudit(
      {
        userId: p.actorUserId,
        action: "leave_entitlement.create",
        entityName: "leave_entitlement",
        entityId: Number(res.insertId),
        newValue: { ...values, copiedFromDesignationId: p.fromDesignationId },
      },
      tx,
    );
  }
  return rules.length;
}
