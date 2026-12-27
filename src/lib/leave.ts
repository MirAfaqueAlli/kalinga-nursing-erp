import { and, asc, desc, eq, gte, inArray, isNotNull, lt, lte, sql } from "drizzle-orm";

import type { Tx } from "@/db";
import { db, withTransaction } from "@/db";
import {
  academicYear,
  auditLog,
  department,
  designation,
  leaveBalance,
  leaveEntitlement,
  leaveType,
  staff,
  staffLeave,
} from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import {
  clipApprovedLeaves,
  computeEntitledAllowedDays,
  type ApprovedLeaveSpanDTO,
  type LeaveBalanceDTO,
  type LeaveEntitlementRuleDTO,
} from "@/lib/leave-rules";
import { getSetting } from "@/lib/settings";

export * from "@/lib/leave-rules";

export async function getLeavePrincipalThreshold(): Promise<number> {
  const raw = await getSetting<number | string>(
    "leave.principal_approval_threshold_days",
    3,
  );
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 3;
}

export async function getStaffByUserId(userId: number) {
  const rows = await db
    .select({
      staffId: staff.staffId,
      userId: staff.userId,
      deptId: staff.deptId,
      deptName: department.name,
      headUserId: department.headUserId,
      designationId: staff.designationId,
      designationTitle: designation.title,
      employeeCode: staff.employeeCode,
      name: staff.name,
      gender: staff.gender,
      genderId: staff.genderId,
      dob: staff.dob,
      phone: staff.phone,
      email: staff.email,
      address: staff.address,
      photoUrl: staff.photoUrl,
      staffType: staff.staffType,
      staffTypeId: staff.staffTypeId,
      joinDate: staff.joinDate,
      status: staff.status,
    })
    .from(staff)
    .innerJoin(department, eq(staff.deptId, department.deptId))
    .innerJoin(designation, eq(staff.designationId, designation.designationId))
    .where(eq(staff.userId, userId))
    .limit(1);

  return rows[0] ?? null;
}

export async function listStaffEntitlementsForYear(
  ayId: number,
  options?: { includeInactive?: boolean; designationId?: number },
): Promise<Array<LeaveEntitlementRuleDTO & { designationTitle: string | null }>> {
  const conds = [
    eq(leaveEntitlement.ayId, ayId),
    isNotNull(leaveEntitlement.designationId),
  ];
  if (!options?.includeInactive) {
    conds.push(eq(leaveEntitlement.isActive, 1));
    conds.push(eq(leaveType.isActive, 1));
  }
  if (options?.designationId) {
    conds.push(eq(leaveEntitlement.designationId, options.designationId));
  }

  const rows = await db
    .select({
      id: leaveEntitlement.id,
      leaveTypeId: leaveEntitlement.leaveTypeId,
      leaveTypeName: leaveType.name,
      ayId: leaveEntitlement.ayId,
      designationId: leaveEntitlement.designationId,
      designationTitle: designation.title,
      allowedDays: leaveEntitlement.allowedDays,
      carryForwardDays: leaveEntitlement.carryForwardDays,
      maxConsecutiveDays: leaveEntitlement.maxConsecutiveDays,
      minNoticeDays: leaveEntitlement.minNoticeDays,
      requiresDocument: leaveEntitlement.requiresDocument,
      halfDayAllowed: leaveEntitlement.halfDayAllowed,
      allowExceed: leaveEntitlement.allowExceed,
      isActive: leaveEntitlement.isActive,
    })
    .from(leaveEntitlement)
    .innerJoin(leaveType, eq(leaveEntitlement.leaveTypeId, leaveType.leaveTypeId))
    .leftJoin(
      designation,
      eq(leaveEntitlement.designationId, designation.designationId),
    )
    .where(and(...conds))
    .orderBy(asc(designation.title), asc(leaveType.name));

  return rows.map((r) => ({
    id: r.id,
    leaveTypeId: r.leaveTypeId,
    leaveTypeName: r.leaveTypeName,
    ayId: r.ayId,
    designationId: r.designationId,
    designationTitle: r.designationTitle,
    allowedDays: Number(r.allowedDays),
    carryForwardDays: Number(r.carryForwardDays),
    maxConsecutiveDays:
      r.maxConsecutiveDays != null ? Number(r.maxConsecutiveDays) : null,
    minNoticeDays: r.minNoticeDays,
    requiresDocument: r.requiresDocument === 1,
    halfDayAllowed: r.halfDayAllowed === 1,
    allowExceed: r.allowExceed === 1,
    isActive: r.isActive === 1,
  }));
}

export async function getStaffLeaveBalances(
  staffId: number,
  ayId: number,
): Promise<LeaveBalanceDTO[]> {
  const [staffRows, balRows] = await Promise.all([
    db
      .select({ designationId: staff.designationId })
      .from(staff)
      .where(eq(staff.staffId, staffId))
      .limit(1),
    db
      .select({
        id: leaveBalance.id,
        staffId: leaveBalance.staffId,
        ayId: leaveBalance.ayId,
        leaveTypeId: leaveBalance.leaveTypeId,
        leaveTypeName: leaveType.name,
        allowedDays: leaveBalance.allowedDays,
        availedDays: leaveBalance.availedDays,
      })
      .from(leaveBalance)
      .innerJoin(leaveType, eq(leaveBalance.leaveTypeId, leaveType.leaveTypeId))
      .where(
        and(
          eq(leaveBalance.personType, "staff"),
          eq(leaveBalance.staffId, staffId),
          eq(leaveBalance.ayId, ayId),
        ),
      )
      .orderBy(asc(leaveType.name)),
  ]);

  const designationId = staffRows[0]?.designationId;
  const rules = designationId
    ? await listStaffEntitlementsForYear(ayId, { designationId })
    : [];
  const ruleMap = new Map<number, LeaveEntitlementRuleDTO>();
  for (const r of rules) {
    ruleMap.set(r.leaveTypeId, r);
  }

  return balRows.map((b) => {
    const allowed = Number(b.allowedDays);
    const availed = Number(b.availedDays);
    return {
      id: b.id,
      staffId: b.staffId ?? staffId,
      ayId: b.ayId,
      leaveTypeId: b.leaveTypeId,
      leaveTypeName: b.leaveTypeName,
      allowedDays: allowed,
      availedDays: availed,
      remainingDays: Number((allowed - availed).toFixed(2)),
      rule: ruleMap.get(b.leaveTypeId) ?? null,
    };
  });
}

/** Balances whose days someone set by hand (Leave Rules & Balances → Change days). */
async function handSetBalanceIds(tx: Tx, balanceIds: number[]): Promise<Set<number>> {
  if (balanceIds.length === 0) return new Set();
  const rows = await tx
    .selectDistinct({ id: auditLog.entityId })
    .from(auditLog)
    .where(
      and(
        eq(auditLog.entityName, "leave_balance"),
        inArray(auditLog.entityId, balanceIds.map(String)),
        eq(auditLog.action, "leave_balance.adjust"),
      ),
    );
  return new Set(rows.map((r) => Number(r.id)));
}

/**
 * Creates the missing leave balances of active staff (or one person) for a
 * year from its leave rules, with capped carry-forward from the year before,
 * and brings the others in line with today's rules. Days taken never change,
 * and neither do days someone set by hand. With `onlyMissing`, existing
 * balances are left alone.
 */
export async function ensureStaffLeaveBalancesForAcademicYear(
  params: {
    ayId: number;
    staffId?: number;
    actorUserId?: number | null;
    onlyMissing?: boolean;
  },
  externalTx?: Tx,
): Promise<{
  staffProcessed: number;
  /** Balances in place afterwards: created, updated or already right. */
  balancesUpserted: number;
  created: number;
  updated: number;
  /** Left alone because someone set the days by hand. */
  kept: number;
}> {
  const run = async (tx: Tx) => {
    const none = { staffProcessed: 0, balancesUpserted: 0, created: 0, updated: 0, kept: 0 };
    const [targetAy] = await tx
      .select()
      .from(academicYear)
      .where(eq(academicYear.ayId, params.ayId))
      .limit(1);
    if (!targetAy) {
      throw new Error(`Academic year ${params.ayId} not found.`);
    }

    // The year just before, for carry-forward.
    const priorAys = await tx
      .select({ ayId: academicYear.ayId })
      .from(academicYear)
      .where(
        targetAy.startDate
          ? and(
              eq(academicYear.institutionId, targetAy.institutionId),
              lt(academicYear.startDate, targetAy.startDate),
            )
          : and(
              eq(academicYear.institutionId, targetAy.institutionId),
              lt(academicYear.ayId, targetAy.ayId),
            ),
      )
      .orderBy(desc(academicYear.startDate), desc(academicYear.ayId))
      .limit(1);
    const prevAyId = priorAys[0]?.ayId ?? null;

    const [entRows, staffList] = await Promise.all([
      tx
        .select()
        .from(leaveEntitlement)
        .where(
          and(
            eq(leaveEntitlement.ayId, params.ayId),
            eq(leaveEntitlement.isActive, 1),
            isNotNull(leaveEntitlement.designationId),
          ),
        ),
      tx
        .select({ staffId: staff.staffId, designationId: staff.designationId })
        .from(staff)
        .where(params.staffId ? eq(staff.staffId, params.staffId) : eq(staff.status, "active")),
    ]);
    if (entRows.length === 0 || staffList.length === 0) return none;

    const balanceRows = await tx
      .select({
        id: leaveBalance.id,
        staffId: leaveBalance.staffId,
        ayId: leaveBalance.ayId,
        leaveTypeId: leaveBalance.leaveTypeId,
        allowedDays: leaveBalance.allowedDays,
        availedDays: leaveBalance.availedDays,
      })
      .from(leaveBalance)
      .where(
        and(
          eq(leaveBalance.personType, "staff"),
          inArray(leaveBalance.ayId, prevAyId ? [params.ayId, prevAyId] : [params.ayId]),
          params.staffId ? eq(leaveBalance.staffId, params.staffId) : undefined,
        ),
      );
    const balanceOf = new Map(balanceRows.map((b) => [`${b.ayId}:${b.staffId}:${b.leaveTypeId}`, b]));
    const handSet = params.onlyMissing
      ? new Set<number>()
      : await handSetBalanceIds(
          tx,
          balanceRows.filter((b) => b.ayId === params.ayId).map((b) => b.id),
        );

    const done = { ...none };
    for (const s of staffList) {
      const rules = entRows.filter((e) => e.designationId === s.designationId);
      if (rules.length > 0) done.staffProcessed += 1;
      for (const ent of rules) {
        done.balancesUpserted += 1;
        const now = balanceOf.get(`${params.ayId}:${s.staffId}:${ent.leaveTypeId}`);
        if (now && params.onlyMissing) continue;
        if (now && handSet.has(now.id)) {
          done.kept += 1;
          continue;
        }
        const prev = prevAyId ? balanceOf.get(`${prevAyId}:${s.staffId}:${ent.leaveTypeId}`) : undefined;
        const allowedDays = computeEntitledAllowedDays({
          baseAllowedDays: Number(ent.allowedDays),
          carryForwardCap: Number(ent.carryForwardDays),
          prevAllowedDays: prev ? Number(prev.allowedDays) : undefined,
          prevAvailedDays: prev ? Number(prev.availedDays) : undefined,
        });
        if (!now) {
          await tx
            .insert(leaveBalance)
            .values({
              personType: "staff",
              staffId: s.staffId,
              enrollmentId: null,
              ayId: params.ayId,
              leaveTypeId: ent.leaveTypeId,
              allowedDays: allowedDays.toFixed(2),
              availedDays: "0.00",
              createdBy: params.actorUserId ?? null,
            })
            // Someone else created it a moment ago: theirs stays.
            .onDuplicateKeyUpdate({ set: { id: sql`${leaveBalance.id}` } });
          done.created += 1;
        } else if (Number(now.allowedDays) !== allowedDays) {
          await tx
            .update(leaveBalance)
            .set({ allowedDays: allowedDays.toFixed(2) })
            .where(eq(leaveBalance.id, now.id));
          done.updated += 1;
        }
      }
    }

    if (done.created + done.updated > 0) {
      await recordAudit(
        {
          userId: params.actorUserId ?? null,
          action: "leave_balance.generate",
          entityName: "leave_balance",
          entityId: params.staffId ? `staff:${params.staffId}` : `ay:${params.ayId}`,
          newValue: { ayId: params.ayId, staffId: params.staffId ?? null, ...done },
        },
        tx,
      );
    }
    return done;
  };

  return externalTx ? run(externalTx) : withTransaction(run);
}

/**
 * Exported service function (for C7 timetable/substitutions, C17 attendance):
 * returns all approved leaves for `staffId` overlapping `[from, to]`.
 */
export async function getApprovedLeaveRanges(
  staffId: number,
  from: string,
  to: string,
): Promise<ApprovedLeaveSpanDTO[]> {
  const rows = await db
    .select({
      leaveId: staffLeave.leaveId,
      staffId: staffLeave.staffId,
      leaveTypeId: staffLeave.leaveTypeId,
      leaveTypeName: leaveType.name,
      fromDate: staffLeave.fromDate,
      toDate: staffLeave.toDate,
      days: staffLeave.days,
      halfDay: staffLeave.halfDay,
      halfDaySlot: staffLeave.halfDaySlot,
      reason: staffLeave.reason,
      status: staffLeave.status,
    })
    .from(staffLeave)
    .innerJoin(leaveType, eq(staffLeave.leaveTypeId, leaveType.leaveTypeId))
    .where(
      and(
        eq(staffLeave.staffId, staffId),
        eq(staffLeave.status, "approved"),
        lte(staffLeave.fromDate, to),
        gte(staffLeave.toDate, from),
      ),
    )
    .orderBy(asc(staffLeave.fromDate));

  return clipApprovedLeaves(
    rows.map((r) => ({
      ...r,
      days: Number(r.days),
      halfDay: r.halfDay === 1,
    })),
    from,
    to,
  );
}

/**
 * Exported service function (for C7/C17): checks if `staffId` has an approved
 * leave covering `date` (`YYYY-MM-DD`).
 */
export async function isStaffOnLeave(
  staffId: number,
  date: string,
): Promise<boolean> {
  const rows = await db
    .select({ leaveId: staffLeave.leaveId })
    .from(staffLeave)
    .where(
      and(
        eq(staffLeave.staffId, staffId),
        eq(staffLeave.status, "approved"),
        lte(staffLeave.fromDate, date),
        gte(staffLeave.toDate, date),
      ),
    )
    .limit(1);

  return rows.length > 0;
}

export async function getDepartmentLeaveCalendar(params: {
  month: string; // YYYY-MM
  deptId?: number;
}) {
  const [yStr, mStr] = params.month.split("-");
  const year = Number(yStr);
  const month = Number(mStr);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const monthStart = `${yStr}-${mStr}-01`;
  const monthEnd = `${yStr}-${mStr}-${String(lastDay).padStart(2, "0")}`;

  const conds = [
    lte(staffLeave.fromDate, monthEnd),
    gte(staffLeave.toDate, monthStart),
    sql`${staffLeave.status} IN ('approved', 'hod_approved', 'pending')`,
  ];
  if (params.deptId) {
    conds.push(eq(staff.deptId, params.deptId));
  }

  const rows = await db
    .select({
      leaveId: staffLeave.leaveId,
      staffId: staffLeave.staffId,
      staffName: staff.name,
      employeeCode: staff.employeeCode,
      deptId: staff.deptId,
      deptName: department.name,
      designationTitle: designation.title,
      leaveTypeName: leaveType.name,
      fromDate: staffLeave.fromDate,
      toDate: staffLeave.toDate,
      days: staffLeave.days,
      halfDay: staffLeave.halfDay,
      halfDaySlot: staffLeave.halfDaySlot,
      status: staffLeave.status,
    })
    .from(staffLeave)
    .innerJoin(staff, eq(staffLeave.staffId, staff.staffId))
    .innerJoin(department, eq(staff.deptId, department.deptId))
    .innerJoin(designation, eq(staff.designationId, designation.designationId))
    .innerJoin(leaveType, eq(staffLeave.leaveTypeId, leaveType.leaveTypeId))
    .where(and(...conds))
    .orderBy(asc(staffLeave.fromDate), asc(staff.name));

  return {
    monthStart,
    monthEnd,
    daysInMonth: lastDay,
    entries: rows.map((r) => ({
      ...r,
      days: Number(r.days),
      halfDay: r.halfDay === 1,
    })),
  };
}
