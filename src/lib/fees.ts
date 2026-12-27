import { and, asc, desc, eq } from "drizzle-orm";

import { db } from "@/db";
import {
  academicYear,
  feeHead,
  feeStructure,
  feeStructureItem,
  masterValue,
  paymentPlan,
  programme,
} from "@/db/schema";
import { env } from "@/lib/env";
import {
  computeFeePlanBreakdown,
  normalizeFirstDueRule,
  type CalculatedInstallment,
  type FeeCalculationLine,
  type FeeStructureItemInput,
  type FirstDueRule,
} from "@/lib/fee-calc";
import { getSetting } from "@/lib/settings";

export type CalculateFeePlanResult = {
  structureId: number;
  structureName: string;
  programmeName: string;
  academicYearLabel: string;
  yearNo: number;
  categoryLabel: string | null;
  planId: number;
  planName: string;
  monthsPerInstallment: number;
  installmentsPerYear: number;
  isHosteller: boolean;
  startDate: string;
  firstDueRule: FirstDueRule;
  dueDayOfMonth: number;
  lines: FeeCalculationLine[];
  totalPaise: number;
  total: number;
  recurringTotalPaise: number;
  recurringTotal: number;
  oneTimeTotalPaise: number;
  oneTimeTotal: number;
  installments: CalculatedInstallment[];
};

export function todayCollegeIso(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: env.APP_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

/** The time now at the college, "22:23:10". Goes with `todayCollegeIso`. */
export function collegeTime(): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: env.APP_TIMEZONE,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).format(new Date());
}

export async function getFeeDueSettings(): Promise<{
  firstDueRule: FirstDueRule;
  dueDayOfMonth: number;
}> {
  const [rawFirstDue, rawDueDay] = await Promise.all([
    getSetting<unknown>("fees.first_due_rule", {
      mode: "admission_plus_days",
      offsetDays: 15,
    }),
    getSetting<number>("fees.due_day_of_month", 10),
  ]);

  const dueDayNum = Number(rawDueDay);
  return {
    firstDueRule: normalizeFirstDueRule(rawFirstDue),
    dueDayOfMonth:
      Number.isFinite(dueDayNum) && dueDayNum >= 1 && dueDayNum <= 31
        ? Math.round(dueDayNum)
        : 10,
  };
}

/**
 * What a student pays for the year: the lines, the exact total and the instalments with dates.
 * A fee type that was switched off later stays in the fees that have it.
 */
export async function calculateFeePlan(params: {
  structureId: number;
  isHosteller: boolean;
  planId: number;
  startDate?: string | null;
  /** The fee and plan the student has already: these may be switched off. */
  keeps?: { structureId?: number; planId?: number };
}, runner: Pick<typeof db, "select"> = db): Promise<CalculateFeePlanResult> {
  const [structRows, itemRows, planRows, dueSettings] = await Promise.all([
    runner
      .select({
        structureId: feeStructure.structureId,
        name: feeStructure.name,
        yearNo: feeStructure.yearNo,
        category: feeStructure.category,
        categoryLabel: masterValue.label,
        programmeName: programme.name,
        ayLabel: academicYear.label,
        ayStartDate: academicYear.startDate,
        ayEndDate: academicYear.endDate,
        isActive: feeStructure.isActive,
      })
      .from(feeStructure)
      .innerJoin(programme, eq(feeStructure.programmeId, programme.programmeId))
      .innerJoin(academicYear, eq(feeStructure.ayId, academicYear.ayId))
      .leftJoin(masterValue, eq(feeStructure.categoryId, masterValue.valueId))
      .where(eq(feeStructure.structureId, params.structureId))
      .limit(1),
    runner
      .select({
        itemId: feeStructureItem.itemId,
        headId: feeStructureItem.headId,
        headName: feeHead.name,
        appliesTo: feeHead.appliesTo,
        isRefundable: feeHead.isRefundable,
        amount: feeStructureItem.amount,
        isOneTime: feeStructureItem.isOneTime,
        isActive: feeStructureItem.isActive,
      })
      .from(feeStructureItem)
      .innerJoin(feeHead, eq(feeStructureItem.headId, feeHead.headId))
      .where(
        and(
          eq(feeStructureItem.structureId, params.structureId),
          eq(feeStructureItem.isActive, 1),
        ),
      )
      .orderBy(desc(feeStructureItem.isOneTime), asc(feeHead.name)),
    runner
      .select()
      .from(paymentPlan)
      .where(eq(paymentPlan.planId, params.planId))
      .limit(1),
    getFeeDueSettings(),
  ]);

  if (structRows.length === 0 || (structRows[0].isActive !== 1 && params.keeps?.structureId !== params.structureId)) {
    throw new Error("This fee was changed a moment ago. Load the page again.");
  }
  if (planRows.length === 0 || (planRows[0].isActive !== 1 && params.keeps?.planId !== params.planId)) {
    throw new Error("This way of paying is switched off. Choose another one.");
  }

  const struct = structRows[0];
  const plan = planRows[0];

  const resolvedStartDate =
    params.startDate && /^\d{4}-\d{2}-\d{2}$/.test(params.startDate)
      ? params.startDate
      : (struct.ayStartDate ?? todayCollegeIso());

  const items: FeeStructureItemInput[] = itemRows.map((r) => ({
    itemId: r.itemId,
    headId: r.headId,
    headName: r.headName,
    appliesTo: r.appliesTo,
    isRefundable: r.isRefundable === 1,
    amount: Number(r.amount) || 0,
    isOneTime: r.isOneTime === 1,
    isActive: r.isActive === 1,
  }));

  const breakdown = computeFeePlanBreakdown({
    items,
    isHosteller: params.isHosteller,
    plan: {
      planId: plan.planId,
      name: plan.name,
      monthsPerInstallment: plan.monthsPerInstallment,
      installmentsPerYear: plan.installmentsPerYear,
    },
    startDate: resolvedStartDate,
    academicYearStartDate: struct.ayStartDate,
    academicYearEndDate: struct.ayEndDate,
    firstDueRule: dueSettings.firstDueRule,
    dueDayOfMonth: dueSettings.dueDayOfMonth,
  });

  return {
    structureId: struct.structureId,
    structureName:
      struct.name || `${struct.programmeName} Year ${struct.yearNo} (${struct.ayLabel})`,
    programmeName: struct.programmeName,
    academicYearLabel: struct.ayLabel,
    yearNo: struct.yearNo,
    categoryLabel: struct.categoryLabel ?? struct.category ?? null,
    planId: plan.planId,
    planName: plan.name,
    monthsPerInstallment: plan.monthsPerInstallment,
    installmentsPerYear: plan.installmentsPerYear,
    isHosteller: params.isHosteller,
    startDate: resolvedStartDate,
    firstDueRule: dueSettings.firstDueRule,
    dueDayOfMonth: dueSettings.dueDayOfMonth,
    lines: breakdown.lines,
    totalPaise: breakdown.totalPaise,
    total: breakdown.total,
    recurringTotalPaise: breakdown.recurringTotalPaise,
    recurringTotal: breakdown.recurringTotal,
    oneTimeTotalPaise: breakdown.oneTimeTotalPaise,
    oneTimeTotal: breakdown.oneTimeTotal,
    installments: breakdown.installments,
  };
}
