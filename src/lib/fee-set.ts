/** What the college set up for the fees: the fee of a course and year, the plan of new students, the late fine. */
import { and, asc, desc, eq, exists, gt, isNotNull, isNull, sql } from "drizzle-orm";

import { db } from "@/db";
import { feeStructure, feeStructureItem, lateFeeRule, paymentPlan } from "@/db/schema";
import { env } from "@/lib/env";
import { getSetting } from "@/lib/settings";

type Runner = Pick<typeof db, "select">;

export const DEFAULT_PLAN_KEY = "fees.default_plan";

/** A fee that students can get: switched on, for everybody, and with an amount. An empty one counts as not set. */
export const isFeeSet = () =>
  and(
    eq(feeStructure.isActive, 1),
    isNull(feeStructure.categoryId),
    exists(
      db
        .select({ x: sql`1` })
        .from(feeStructureItem)
        .where(and(eq(feeStructureItem.structureId, feeStructure.structureId), eq(feeStructureItem.isActive, 1), gt(feeStructureItem.amount, "0"))),
    ),
  );

export type FeeSlot = { programmeId: number; ayId: number; yearNo: number };

/** The fee new students of this course and year get; null while it is not set. */
export async function findFee(x: FeeSlot, runner: Runner = db): Promise<{ structureId: number; name: string } | null> {
  const [row] = await runner
    .select({ structureId: feeStructure.structureId, name: feeStructure.name })
    .from(feeStructure)
    .where(and(eq(feeStructure.programmeId, x.programmeId), eq(feeStructure.ayId, x.ayId), eq(feeStructure.yearNo, x.yearNo), isFeeSet()))
    .orderBy(desc(feeStructure.structureId))
    .limit(1);
  return row ?? null;
}

export type Plan = { planId: number; name: string; count: number; months: number };

/** The way of paying that new students get: the chosen one, else the usual four instalments. */
export async function getDefaultPlan(runner: Runner = db): Promise<Plan | null> {
  const [plans, chosen] = await Promise.all([
    runner
      .select({ planId: paymentPlan.planId, name: paymentPlan.name, count: paymentPlan.installmentsPerYear, months: paymentPlan.monthsPerInstallment })
      .from(paymentPlan)
      .where(eq(paymentPlan.isActive, 1))
      .orderBy(asc(paymentPlan.monthsPerInstallment), asc(paymentPlan.planId)),
    getSetting<number | null>(DEFAULT_PLAN_KEY, null),
  ]);
  return plans.find((p) => p.planId === Number(chosen)) ?? plans.find((p) => p.count === 4) ?? plans.find((p) => p.count === 1) ?? plans[0] ?? null;
}

export type LateFineRule = { ruleId: number; afterDays: number; perDay: number; most: number; /** No day before this one is fined. */ from: string };

/**
 * The late fine, null while there is none. Only a rule that somebody at the college entered counts:
 * the one the ERP was set up with has nobody's name on it and is never charged.
 */
export async function getLateFineRule(runner: Runner = db): Promise<LateFineRule | null> {
  const [r] = await runner
    .select()
    .from(lateFeeRule)
    .where(and(eq(lateFeeRule.isActive, 1), isNull(lateFeeRule.headId), isNotNull(lateFeeRule.createdBy)))
    .orderBy(desc(lateFeeRule.ruleId))
    .limit(1);
  if (!r || Number(r.finePerDay) <= 0) return null;
  const from = new Intl.DateTimeFormat("en-CA", { timeZone: env.APP_TIMEZONE }).format(new Date(`${r.createdAt.replace(" ", "T")}Z`));
  return { ruleId: r.ruleId, afterDays: r.afterDays, perDay: Number(r.finePerDay), most: Number(r.maxFine), from };
}
