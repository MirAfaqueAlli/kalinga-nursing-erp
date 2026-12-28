import { and, asc, desc, eq, gte, inArray, isNotNull, lt, lte, sql } from "drizzle-orm";

import type { Tx } from "@/db";
import { db, withTransaction } from "@/db";
import {
  academicYear,
  batch,
  enrollment,
  leaveBalance,
  leaveEntitlement,
  leaveType,
  programme,
  student,
  studentLeaveRequest,
} from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import {
  allowedAfterRuleChange,
  buildLeaveLedgerByType,
  computeEntitledAllowedDays,
  type LeaveEntitlementRuleDTO,
  type StudentLeaveLedgerTypeRow,
} from "@/lib/leave-rules";
import { rollNoShown } from "@/lib/roll-no";
import { getSetting } from "@/lib/settings";

export type StudentEntitlementRuleDTO = LeaveEntitlementRuleDTO & {
  programmeId: number;
  programmeName: string;
  yearNo: number;
};

export type StudentLeaveBalanceDTO = {
  id: number;
  enrollmentId: number;
  ayId: number;
  leaveTypeId: number;
  leaveTypeName: string;
  allowedDays: number;
  availedDays: number;
  remainingDays: number;
  rule: StudentEntitlementRuleDTO | null;
};

export type ApprovedStudentLeaveDTO = {
  leaveId: number;
  enrollmentId: number;
  leaveTypeId: number | null;
  leaveTypeName: string;
  fromDate: string;
  toDate: string;
  days: number;
  reason: string | null;
};

export type StudentYearLeaveLedger = {
  enrollmentId: number;
  studentId: number;
  ayId: number;
  ayLabel: string;
  yearNo: number;
  programmeId: number;
  programmeName: string;
  batchId: number;
  batchName: string;
  rollNo: string | null;
  types: StudentLeaveLedgerTypeRow[];
  totalAllowedDays: number;
  totalAvailedDays: number;
};

export async function getStudentPrincipalThreshold(): Promise<number> {
  const raw = await getSetting<number | string>(
    "leave.student_principal_approval_threshold_days",
    5,
  );
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 5;
}

export async function listStudentEntitlementsForYear(
  ayId: number,
  options?: { includeInactive?: boolean; programmeId?: number; yearNo?: number },
): Promise<StudentEntitlementRuleDTO[]> {
  const conds = [
    eq(leaveEntitlement.ayId, ayId),
    isNotNull(leaveEntitlement.programmeId),
    isNotNull(leaveEntitlement.yearNo),
  ];
  if (!options?.includeInactive) {
    conds.push(eq(leaveEntitlement.isActive, 1));
    conds.push(eq(leaveType.isActive, 1));
  }
  if (options?.programmeId) {
    conds.push(eq(leaveEntitlement.programmeId, options.programmeId));
  }
  if (options?.yearNo) {
    conds.push(eq(leaveEntitlement.yearNo, options.yearNo));
  }

  const rows = await db
    .select({
      id: leaveEntitlement.id,
      leaveTypeId: leaveEntitlement.leaveTypeId,
      leaveTypeName: leaveType.name,
      ayId: leaveEntitlement.ayId,
      programmeId: leaveEntitlement.programmeId,
      programmeName: programme.name,
      yearNo: leaveEntitlement.yearNo,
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
    .innerJoin(programme, eq(leaveEntitlement.programmeId, programme.programmeId))
    .where(and(...conds))
    .orderBy(asc(programme.name), asc(leaveEntitlement.yearNo), asc(leaveType.name));

  return rows.map((r) => ({
    id: r.id,
    leaveTypeId: r.leaveTypeId,
    leaveTypeName: r.leaveTypeName,
    ayId: r.ayId,
    designationId: null,
    programmeId: r.programmeId!,
    programmeName: r.programmeName,
    yearNo: r.yearNo!,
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

/** Balances of the student's enrollment in the year before, for carry-forward. */
async function previousYearBalances(
  tx: Tx,
  en: { enrollmentId: number; studentId: number; ayStart: string | null },
): Promise<Map<number, { allowed: number; availed: number }>> {
  const prior = await tx
    .select({ enrollmentId: enrollment.enrollmentId })
    .from(enrollment)
    .innerJoin(academicYear, eq(enrollment.ayId, academicYear.ayId))
    .where(
      en.ayStart
        ? and(eq(enrollment.studentId, en.studentId), lt(academicYear.startDate, en.ayStart))
        : and(eq(enrollment.studentId, en.studentId), lt(enrollment.enrollmentId, en.enrollmentId)),
    )
    .orderBy(desc(academicYear.startDate), desc(enrollment.enrollmentId))
    .limit(1);
  const map = new Map<number, { allowed: number; availed: number }>();
  if (prior.length === 0) return map;
  const rows = await tx
    .select({
      leaveTypeId: leaveBalance.leaveTypeId,
      allowedDays: leaveBalance.allowedDays,
      availedDays: leaveBalance.availedDays,
    })
    .from(leaveBalance)
    .where(
      and(eq(leaveBalance.personType, "student"), eq(leaveBalance.enrollmentId, prior[0].enrollmentId)),
    );
  for (const b of rows) {
    map.set(b.leaveTypeId, { allowed: Number(b.allowedDays), availed: Number(b.availedDays) });
  }
  return map;
}

/**
 * Exported service function (called by C5 admission, C5/C23 promotion, import and leave approval):
 * creates or updates student `leave_balance` rows (`person_type = 'student'`) for
 * `enrollmentId` from active `(ay_id, programme_id, year_no)` rules, preserving `availed_days`.
 */
export async function createLeaveBalances(
  enrollmentId: number,
  options?: {
    actorUserId?: number | null;
    /** Only add the balances that don't exist yet; existing ones stay as they are. */
    missingOnly?: boolean;
  },
  externalTx?: Tx,
): Promise<{ enrollmentId: number; ayId: number; balancesUpserted: number }> {
  const run = async (tx: Tx) => {
    const rows = await tx
      .select({
        enrollmentId: enrollment.enrollmentId,
        studentId: enrollment.studentId,
        ayId: enrollment.ayId,
        yearNo: enrollment.yearNo,
        programmeId: batch.programmeId,
        instId: academicYear.institutionId,
        ayStart: academicYear.startDate,
      })
      .from(enrollment)
      .innerJoin(batch, eq(enrollment.batchId, batch.batchId))
      .innerJoin(academicYear, eq(enrollment.ayId, academicYear.ayId))
      .where(eq(enrollment.enrollmentId, enrollmentId))
      .limit(1);

    if (rows.length === 0) {
      return { enrollmentId, ayId: 0, balancesUpserted: 0 };
    }
    const en = rows[0];

    const ruleRows = await tx
      .select({
        leaveTypeId: leaveEntitlement.leaveTypeId,
        allowedDays: leaveEntitlement.allowedDays,
        carryForwardDays: leaveEntitlement.carryForwardDays,
      })
      .from(leaveEntitlement)
      .innerJoin(leaveType, eq(leaveEntitlement.leaveTypeId, leaveType.leaveTypeId))
      .where(
        and(
          eq(leaveEntitlement.ayId, en.ayId),
          eq(leaveEntitlement.programmeId, en.programmeId),
          eq(leaveEntitlement.yearNo, en.yearNo),
          eq(leaveEntitlement.isActive, 1),
          eq(leaveType.isActive, 1),
        ),
      );

    let entRows = ruleRows;
    if (options?.missingOnly) {
      const have = await tx
        .select({ leaveTypeId: leaveBalance.leaveTypeId })
        .from(leaveBalance)
        .where(
          and(
            eq(leaveBalance.personType, "student"),
            eq(leaveBalance.enrollmentId, en.enrollmentId),
            eq(leaveBalance.ayId, en.ayId),
          ),
        );
      const haveIds = new Set(have.map((h) => h.leaveTypeId));
      entRows = ruleRows.filter((e) => !haveIds.has(e.leaveTypeId));
    }

    if (entRows.length === 0) {
      return { enrollmentId, ayId: en.ayId, balancesUpserted: 0 };
    }

    const prevMap = await previousYearBalances(tx, en);

    let upserted = 0;
    for (const ent of entRows) {
      const prev = prevMap.get(ent.leaveTypeId);
      const allowedDays = computeEntitledAllowedDays({
        baseAllowedDays: Number(ent.allowedDays),
        carryForwardCap: Number(ent.carryForwardDays),
        prevAllowedDays: prev?.allowed,
        prevAvailedDays: prev?.availed,
      });

      await tx
        .insert(leaveBalance)
        .values({
          personType: "student",
          staffId: null,
          enrollmentId: en.enrollmentId,
          ayId: en.ayId,
          leaveTypeId: ent.leaveTypeId,
          allowedDays: allowedDays.toFixed(2),
          availedDays: "0.00",
          createdBy: options?.actorUserId ?? null,
        })
        .onDuplicateKeyUpdate({
          set: {
            allowedDays: sql`VALUES(allowed_days)`,
          },
        });
      upserted += 1;
    }

    if (upserted > 0) {
      await recordAudit(
        {
          userId: options?.actorUserId ?? null,
          action: "leave_balance.student_generate",
          entityName: "leave_balance",
          entityId: `enrollment:${en.enrollmentId}`,
          newValue: {
            enrollmentId: en.enrollmentId,
            ayId: en.ayId,
            programmeId: en.programmeId,
            yearNo: en.yearNo,
            balancesUpserted: upserted,
          },
        },
        tx,
      );
    }

    return { enrollmentId, ayId: en.ayId, balancesUpserted: upserted };
  };

  return externalTx ? run(externalTx) : withTransaction(run);
}

type RuleDays = { allowedDays: number; carryForwardDays: number };

/**
 * After a leave rule is added or changed: gives it to the students already in that
 * programme year. Balances changed by hand stay (`kept`).
 */
export async function applyLeaveRuleToStudents(
  params: {
    ayId: number;
    programmeId: number;
    yearNo: number;
    leaveTypeId: number;
    oldRule: RuleDays | null;
    newRule: RuleDays;
    actorUserId: number;
  },
  tx: Tx,
): Promise<{ updated: number; kept: number }> {
  const students = await tx
    .select({
      enrollmentId: enrollment.enrollmentId,
      studentId: enrollment.studentId,
      ayStart: academicYear.startDate,
      balanceId: leaveBalance.id,
      allowedDays: leaveBalance.allowedDays,
    })
    .from(enrollment)
    .innerJoin(batch, eq(enrollment.batchId, batch.batchId))
    .innerJoin(academicYear, eq(enrollment.ayId, academicYear.ayId))
    .leftJoin(
      leaveBalance,
      and(
        eq(leaveBalance.personType, "student"),
        eq(leaveBalance.enrollmentId, enrollment.enrollmentId),
        eq(leaveBalance.ayId, enrollment.ayId),
        eq(leaveBalance.leaveTypeId, params.leaveTypeId),
      ),
    )
    .where(
      and(
        eq(enrollment.ayId, params.ayId),
        eq(batch.programmeId, params.programmeId),
        eq(enrollment.yearNo, params.yearNo),
        inArray(enrollment.status, ["active", "promoted", "detained"]),
      ),
    );

  const changed: Array<{ enrollmentId: number; from: number | null; to: number }> = [];
  let kept = 0;
  for (const st of students) {
    const prev = (await previousYearBalances(tx, st)).get(params.leaveTypeId);
    const daysFor = (rule: RuleDays) =>
      computeEntitledAllowedDays({
        baseAllowedDays: rule.allowedDays,
        carryForwardCap: rule.carryForwardDays,
        prevAllowedDays: prev?.allowed,
        prevAvailedDays: prev?.availed,
      });
    const current = st.balanceId === null ? null : Number(st.allowedDays);
    const newAllowed = daysFor(params.newRule);
    const next = allowedAfterRuleChange({
      currentAllowed: current,
      oldAllowed: params.oldRule ? daysFor(params.oldRule) : 0,
      newAllowed,
    });
    if (next !== newAllowed) kept += 1;
    if (next === current) continue;
    if (st.balanceId === null) {
      await tx.insert(leaveBalance).values({
        personType: "student",
        staffId: null,
        enrollmentId: st.enrollmentId,
        ayId: params.ayId,
        leaveTypeId: params.leaveTypeId,
        allowedDays: next.toFixed(2),
        availedDays: "0.00",
        createdBy: params.actorUserId,
      });
    } else {
      await tx
        .update(leaveBalance)
        .set({ allowedDays: next.toFixed(2) })
        .where(eq(leaveBalance.id, st.balanceId));
    }
    changed.push({ enrollmentId: st.enrollmentId, from: current, to: next });
  }

  if (changed.length > 0) {
    await recordAudit(
      {
        userId: params.actorUserId,
        action: "leave_balance.rule_applied",
        entityName: "leave_balance",
        entityId: `leave_type:${params.leaveTypeId}`,
        newValue: {
          ayId: params.ayId,
          programmeId: params.programmeId,
          yearNo: params.yearNo,
          leaveTypeId: params.leaveTypeId,
          changed,
          keptAsSetByHand: kept,
        },
      },
      tx,
    );
  }
  return { updated: changed.length, kept };
}

export async function getStudentLeaveBalances(
  enrollmentId: number,
  ayId?: number,
): Promise<StudentLeaveBalanceDTO[]> {
  const enRows = await db
    .select({
      enrollmentId: enrollment.enrollmentId,
      ayId: enrollment.ayId,
      yearNo: enrollment.yearNo,
      programmeId: batch.programmeId,
    })
    .from(enrollment)
    .innerJoin(batch, eq(enrollment.batchId, batch.batchId))
    .where(eq(enrollment.enrollmentId, enrollmentId))
    .limit(1);

  if (enRows.length === 0) return [];
  const en = enRows[0];
  const targetAyId = ayId ?? en.ayId;

  const [balRows, rules] = await Promise.all([
    db
      .select({
        id: leaveBalance.id,
        enrollmentId: leaveBalance.enrollmentId,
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
          eq(leaveBalance.personType, "student"),
          eq(leaveBalance.enrollmentId, enrollmentId),
          eq(leaveBalance.ayId, targetAyId),
        ),
      )
      .orderBy(asc(leaveType.name)),
    listStudentEntitlementsForYear(targetAyId, {
      programmeId: en.programmeId,
      yearNo: en.yearNo,
    }),
  ]);

  const ruleMap = new Map<number, StudentEntitlementRuleDTO>();
  for (const r of rules) ruleMap.set(r.leaveTypeId, r);

  const balMap = new Map<number, (typeof balRows)[number]>();
  for (const b of balRows) balMap.set(b.leaveTypeId, b);

  // Merge configured rules not yet materialized into leave_balance for clarity
  const combined: StudentLeaveBalanceDTO[] = [];
  for (const b of balRows) {
    const allowed = Number(b.allowedDays);
    const availed = Number(b.availedDays);
    combined.push({
      id: b.id,
      enrollmentId,
      ayId: b.ayId,
      leaveTypeId: b.leaveTypeId,
      leaveTypeName: b.leaveTypeName,
      allowedDays: allowed,
      availedDays: availed,
      remainingDays: Number((allowed - availed).toFixed(2)),
      rule: ruleMap.get(b.leaveTypeId) ?? null,
    });
  }

  for (const r of rules) {
    if (balMap.has(r.leaveTypeId)) continue;
    combined.push({
      id: 0,
      enrollmentId,
      ayId: targetAyId,
      leaveTypeId: r.leaveTypeId,
      leaveTypeName: r.leaveTypeName,
      allowedDays: r.allowedDays,
      availedDays: 0,
      remainingDays: r.allowedDays,
      rule: r,
    });
  }

  return combined.sort((a, b) => a.leaveTypeName.localeCompare(b.leaveTypeName));
}

/**
 * Exported service function (for C8 Attendance):
 * returns approved leave(s) for `enrollmentId` covering `date` (`YYYY-MM-DD`).
 */
export async function getApprovedStudentLeave(
  enrollmentId: number,
  date: string,
): Promise<ApprovedStudentLeaveDTO[]> {
  const rows = await db
    .select({
      leaveId: studentLeaveRequest.leaveId,
      enrollmentId: studentLeaveRequest.enrollmentId,
      leaveTypeId: studentLeaveRequest.leaveTypeId,
      leaveTypeText: studentLeaveRequest.leaveType,
      leaveTypeMasterName: leaveType.name,
      fromDate: studentLeaveRequest.fromDate,
      toDate: studentLeaveRequest.toDate,
      days: studentLeaveRequest.days,
      reason: studentLeaveRequest.reason,
    })
    .from(studentLeaveRequest)
    .leftJoin(leaveType, eq(studentLeaveRequest.leaveTypeId, leaveType.leaveTypeId))
    .where(
      and(
        eq(studentLeaveRequest.enrollmentId, enrollmentId),
        eq(studentLeaveRequest.status, "approved"),
        lte(studentLeaveRequest.fromDate, date),
        gte(studentLeaveRequest.toDate, date),
      ),
    )
    .orderBy(asc(studentLeaveRequest.fromDate));

  return rows.map((r) => ({
    leaveId: r.leaveId,
    enrollmentId: r.enrollmentId,
    leaveTypeId: r.leaveTypeId,
    leaveTypeName: r.leaveTypeMasterName ?? r.leaveTypeText ?? "Leave",
    fromDate: r.fromDate,
    toDate: r.toDate,
    days: Number(r.days),
    reason: r.reason,
  }));
}

export async function isStudentOnApprovedLeave(
  enrollmentId: number,
  date: string,
): Promise<boolean> {
  const matches = await getApprovedStudentLeave(enrollmentId, date);
  return matches.length > 0;
}

/**
 * Exported service function: builds the structured leave ledger (per leave type
 * with allowed, availed, remaining, and individual approved date ranges) for
 * one `enrollmentId`. Used by C6 UI, leave ledger views, and docbook print.
 */
export async function getLeaveLedger(
  enrollmentId: number,
  options?: { includeAllStatuses?: boolean },
): Promise<StudentYearLeaveLedger | null> {
  const enRows = await db
    .select({
      enrollmentId: enrollment.enrollmentId,
      studentId: enrollment.studentId,
      ayId: enrollment.ayId,
      ayLabel: academicYear.label,
      yearNo: enrollment.yearNo,
      programmeId: programme.programmeId,
      programmeName: programme.name,
      batchId: batch.batchId,
      batchName: batch.name,
      rollNo: rollNoShown,
    })
    .from(enrollment)
    .innerJoin(batch, eq(enrollment.batchId, batch.batchId))
    .innerJoin(programme, eq(batch.programmeId, programme.programmeId))
    .innerJoin(academicYear, eq(enrollment.ayId, academicYear.ayId))
    .where(eq(enrollment.enrollmentId, enrollmentId))
    .limit(1);

  if (enRows.length === 0) return null;
  const en = enRows[0];

  const [balRows, entRows, reqRows] = await Promise.all([
    db
      .select({
        leaveTypeId: leaveBalance.leaveTypeId,
        leaveTypeName: leaveType.name,
        allowedDays: leaveBalance.allowedDays,
        availedDays: leaveBalance.availedDays,
      })
      .from(leaveBalance)
      .innerJoin(leaveType, eq(leaveBalance.leaveTypeId, leaveType.leaveTypeId))
      .where(
        and(
          eq(leaveBalance.personType, "student"),
          eq(leaveBalance.enrollmentId, enrollmentId),
          eq(leaveBalance.ayId, en.ayId),
        ),
      ),
    listStudentEntitlementsForYear(en.ayId, {
      programmeId: en.programmeId,
      yearNo: en.yearNo,
    }),
    db
      .select({
        leaveId: studentLeaveRequest.leaveId,
        leaveTypeId: studentLeaveRequest.leaveTypeId,
        leaveTypeText: studentLeaveRequest.leaveType,
        leaveTypeMasterName: leaveType.name,
        fromDate: studentLeaveRequest.fromDate,
        toDate: studentLeaveRequest.toDate,
        days: studentLeaveRequest.days,
        reason: studentLeaveRequest.reason,
        status: studentLeaveRequest.status,
      })
      .from(studentLeaveRequest)
      .leftJoin(leaveType, eq(studentLeaveRequest.leaveTypeId, leaveType.leaveTypeId))
      .where(eq(studentLeaveRequest.enrollmentId, enrollmentId))
      .orderBy(asc(studentLeaveRequest.fromDate), asc(studentLeaveRequest.leaveId)),
  ]);

  const balIds = new Set(balRows.map((b) => b.leaveTypeId));
  const mergedBalances = [
    ...balRows.map((b) => ({
      leaveTypeId: b.leaveTypeId,
      leaveTypeName: b.leaveTypeName,
      allowedDays: Number(b.allowedDays),
      availedDays: Number(b.availedDays),
    })),
    ...entRows
      .filter((r) => !balIds.has(r.leaveTypeId))
      .map((r) => ({
        leaveTypeId: r.leaveTypeId,
        leaveTypeName: r.leaveTypeName,
        allowedDays: r.allowedDays,
        availedDays: 0,
      })),
  ];

  const types = buildLeaveLedgerByType({
    balances: mergedBalances,
    leaves: reqRows.map((r) => ({
      leaveId: r.leaveId,
      leaveTypeId: r.leaveTypeId,
      leaveTypeName: r.leaveTypeMasterName ?? r.leaveTypeText ?? "Leave",
      fromDate: r.fromDate,
      toDate: r.toDate,
      days: Number(r.days),
      reason: r.reason,
      status: r.status,
    })),
    includeAllStatuses: options?.includeAllStatuses,
  });

  const totalAllowedDays = Number(
    types.reduce((sum, t) => sum + t.allowedDays, 0).toFixed(2),
  );
  const totalAvailedDays = Number(
    types.reduce((sum, t) => sum + t.availedDays, 0).toFixed(2),
  );

  return {
    enrollmentId: en.enrollmentId,
    studentId: en.studentId,
    ayId: en.ayId,
    ayLabel: en.ayLabel,
    yearNo: en.yearNo,
    programmeId: en.programmeId,
    programmeName: en.programmeName,
    batchId: en.batchId,
    batchName: en.batchName,
    rollNo: en.rollNo,
    types,
    totalAllowedDays,
    totalAvailedDays,
  };
}

export async function getStudentLeaveLedgersByYear(
  studentId: number,
  options?: { includeAllStatuses?: boolean },
): Promise<StudentYearLeaveLedger[]> {
  const enRows = await db
    .select({ enrollmentId: enrollment.enrollmentId })
    .from(enrollment)
    .where(eq(enrollment.studentId, studentId))
    .orderBy(asc(enrollment.yearNo), asc(enrollment.ayId), asc(enrollment.enrollmentId));

  const ledgers: StudentYearLeaveLedger[] = [];
  for (const row of enRows) {
    const ledger = await getLeaveLedger(row.enrollmentId, options);
    if (ledger) ledgers.push(ledger);
  }
  return ledgers;
}

export async function getStudentEnrollmentForUser(userId: number) {
  const rows = await db
    .select({
      studentId: student.studentId,
      studentName: student.name,
      admissionNo: student.admissionNo,
      email: student.email,
      enrollmentId: enrollment.enrollmentId,
      ayId: enrollment.ayId,
      ayLabel: academicYear.label,
      batchId: enrollment.batchId,
      batchName: batch.name,
      programmeId: programme.programmeId,
      programmeName: programme.name,
      yearNo: enrollment.yearNo,
      rollNo: rollNoShown,
      status: enrollment.status,
    })
    .from(student)
    .innerJoin(enrollment, eq(student.studentId, enrollment.studentId))
    .innerJoin(batch, eq(enrollment.batchId, batch.batchId))
    .innerJoin(programme, eq(batch.programmeId, programme.programmeId))
    .innerJoin(academicYear, eq(enrollment.ayId, academicYear.ayId))
    .where(eq(student.userId, userId))
    .orderBy(
      sql`CASE WHEN ${enrollment.status} = 'active' THEN 0 ELSE 1 END`,
      desc(enrollment.yearNo),
      desc(enrollment.enrollmentId),
    )
    .limit(1);

  return rows[0] ?? null;
}

/** The section of a student in a year; null without one. */
export async function getStudentSectionId(enrollmentId: number): Promise<number | null> {
  const [row] = await db.select({ sectionId: enrollment.sectionId }).from(enrollment).where(eq(enrollment.enrollmentId, enrollmentId)).limit(1);
  return row?.sectionId ?? null;
}
