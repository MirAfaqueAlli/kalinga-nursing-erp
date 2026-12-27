/** Giving the year's fees to students: one of them, or all of a batch without a bill. */
import { and, asc, eq, inArray, notExists, sql } from "drizzle-orm";

import { db, withTransaction } from "@/db";
import {
  academicYear,
  batch,
  enrollment,
  feeCharge,
  feeInstallment,
  feeStructure,
  paymentPlan,
  programme,
  student,
  studentFeePlan,
} from "@/db/schema";
import { assignOrUpdateStudentFeePlan } from "@/lib/billing";
import { isMissingTable } from "@/lib/db-errors";
import { findFee } from "@/lib/fee-set";
import { calculateFeePlan, todayCollegeIso } from "@/lib/fees";
import { loadFeeRows } from "@/lib/fees-overview";

export type PlanOption = { planId: number; name: string; count: number };

export async function listPlanOptions(): Promise<PlanOption[]> {
  return db
    .select({ planId: paymentPlan.planId, name: paymentPlan.name, count: paymentPlan.installmentsPerYear })
    .from(paymentPlan)
    .where(eq(paymentPlan.isActive, 1))
    .orderBy(asc(paymentPlan.installmentsPerYear), asc(paymentPlan.planId));
}

const noPlan = () => notExists(db.select({ x: sql`1` }).from(studentFeePlan).where(eq(studentFeePlan.enrollmentId, enrollment.enrollmentId)));

export type FeeGroup = { key: string; batchId: number; batchName: string; yearNo: number; ayId: number; ayLabel: string; students: number };

/** Batches (and years) with current students whose fees were not given yet. */
export async function listGroupsWithoutFees(): Promise<FeeGroup[]> {
  const groups = new Map<string, FeeGroup>();
  for (const r of await loadFeeRows()) {
    if (!r.current || r.hasFeePlan) continue;
    const key = `${r.batchId}-${r.yearNo}-${r.ayId}`;
    const g = groups.get(key);
    if (g) g.students += 1;
    else groups.set(key, { key, batchId: r.batchId, batchName: r.batchName, yearNo: r.yearNo, ayId: r.ayId, ayLabel: r.ayLabel, students: 1 });
  }
  return [...groups.values()].sort((a, b) => a.batchName.localeCompare(b.batchName) || a.yearNo - b.yearNo);
}

export type GiveStudent = {
  enrollmentId: number;
  name: string;
  numberText: string;
  isHosteller: boolean;
  /** The fee of the course and year; null when none is set. */
  structureId: number | null;
  total: number;
};

export async function listStudentsWithoutFees(g: Pick<FeeGroup, "batchId" | "yearNo" | "ayId">, anyPlanId: number | null): Promise<GiveStudent[]> {
  const rows = await db
    .select({
      enrollmentId: enrollment.enrollmentId,
      name: student.name,
      admissionNo: student.admissionNo,
      rollNo: enrollment.rollNo,
      isHosteller: enrollment.isHosteller,
      programmeId: batch.programmeId,
    })
    .from(enrollment)
    .innerJoin(student, eq(enrollment.studentId, student.studentId))
    .innerJoin(batch, eq(enrollment.batchId, batch.batchId))
    .where(
      and(eq(enrollment.batchId, g.batchId), eq(enrollment.yearNo, g.yearNo), eq(enrollment.ayId, g.ayId), eq(enrollment.status, "active"), noPlan()),
    )
    .orderBy(asc(enrollment.rollNo), asc(student.name));
  if (rows.length === 0) return [];
  const fee = await findFee({ programmeId: rows[0].programmeId, ayId: g.ayId, yearNo: g.yearNo });
  const list = rows.map((r) => ({
    enrollmentId: r.enrollmentId,
    name: r.name,
    numberText: r.rollNo ?? r.admissionNo,
    isHosteller: r.isHosteller === 1,
    structureId: fee?.structureId ?? null,
    total: 0,
  }));
  const totals = new Map<string, number>();
  for (const key of new Set(list.flatMap((x) => (x.structureId ? [`${x.structureId}:${x.isHosteller ? 1 : 0}`] : [])))) {
    const [structureId, h] = key.split(":").map(Number);
    if (anyPlanId) totals.set(key, (await calculateFeePlan({ structureId, isHosteller: h === 1, planId: anyPlanId })).total);
  }
  return list.map((x) => ({ ...x, total: totals.get(`${x.structureId}:${x.isHosteller ? 1 : 0}`) ?? 0 }));
}

export type PlanPreview = {
  dates: string[];
  /** One list of amounts for each different fee in the group. */
  amounts: Array<{ total: number; each: number[]; students: number }>;
};

/** The instalments a group would get with this payment plan. */
export async function previewGroupPlan(students: GiveStudent[], planId: number): Promise<PlanPreview> {
  const today = todayCollegeIso();
  const kinds = new Map<string, number>();
  for (const x of students) if (x.structureId) kinds.set(`${x.structureId}:${x.isHosteller ? 1 : 0}`, (kinds.get(`${x.structureId}:${x.isHosteller ? 1 : 0}`) ?? 0) + 1);
  const out: PlanPreview = { dates: [], amounts: [] };
  for (const [key, n] of kinds) {
    const [structureId, h] = key.split(":").map(Number);
    const r = await calculateFeePlan({ structureId, isHosteller: h === 1, planId, startDate: today });
    out.dates = r.installments.map((i) => i.dueDate);
    const each = r.installments.map((i) => i.amount);
    const same = out.amounts.find((x) => x.total === r.total && x.each.join() === each.join());
    if (same) same.students += n;
    else out.amounts.push({ total: r.total, each, students: n });
  }
  return out;
}

/** Gives the fees to the chosen students, all or none. Whoever got them meanwhile is left as they are. */
export async function giveFeesToGroup(x: {
  group: Pick<FeeGroup, "batchId" | "yearNo" | "ayId">;
  enrollmentIds: number[];
  planId: number;
  dueDates: string[];
  actorUserId: number;
}): Promise<{ given: number }> {
  const wanted = new Set(x.enrollmentIds);
  const list = (await listStudentsWithoutFees(x.group, null)).filter((s) => wanted.has(s.enrollmentId));
  if (list.length === 0) throw new Error("Choose at least one student without fees.");
  const without = list.filter((s) => !s.structureId);
  if (without.length > 0) throw new Error(`No fee is set for ${without[0].name}. Set it in Fee Setup or leave them out.`);
  const today = todayCollegeIso();
  await withTransaction(async (tx) => {
    for (const s of list) {
      const [taken] = await tx.select({ id: studentFeePlan.id }).from(studentFeePlan).where(eq(studentFeePlan.enrollmentId, s.enrollmentId)).limit(1);
      if (taken) throw new Error(`${s.name} got the fees a moment ago. Load the page again.`);
      await assignOrUpdateStudentFeePlan(
        {
          enrollmentId: s.enrollmentId,
          structureId: s.structureId!,
          paymentPlanId: x.planId,
          chosenOn: today,
          dueDates: x.dueDates,
          reason: "Given to the batch",
          actorUserId: x.actorUserId,
        },
        tx,
      );
    }
  });
  return { given: list.length };
}

export type StudentFee = {
  /** The fee of the student's own course and year. */
  fee: { structureId: number; name: string } | null;
  /** The fee on the bill now, when it is another one. */
  wrongFee: string | null;
  planId: number | null;
  chosenOn: string | null;
};

export async function loadStudentFee(enrollmentId: number): Promise<StudentFee> {
  const [en] = await db
    .select({ programmeId: batch.programmeId, ayId: enrollment.ayId, yearNo: enrollment.yearNo })
    .from(enrollment)
    .innerJoin(batch, eq(enrollment.batchId, batch.batchId))
    .where(eq(enrollment.enrollmentId, enrollmentId))
    .limit(1);
  if (!en) throw new Error("This student was not found.");
  const [own, [plan]] = await Promise.all([
    findFee(en),
    db
      .select({
        structureId: studentFeePlan.structureId,
        name: feeStructure.name,
        programmeId: feeStructure.programmeId,
        ayId: feeStructure.ayId,
        yearNo: feeStructure.yearNo,
        yearLabel: academicYear.label,
        programmeName: programme.name,
        planId: studentFeePlan.paymentPlanId,
        chosenOn: studentFeePlan.chosenOn,
      })
      .from(studentFeePlan)
      .innerJoin(feeStructure, eq(studentFeePlan.structureId, feeStructure.structureId))
      .innerJoin(programme, eq(feeStructure.programmeId, programme.programmeId))
      .innerJoin(academicYear, eq(feeStructure.ayId, academicYear.ayId))
      .where(eq(studentFeePlan.enrollmentId, enrollmentId))
      .limit(1),
  ]);
  const wrong = plan && (plan.programmeId !== en.programmeId || plan.ayId !== en.ayId || plan.yearNo !== en.yearNo);
  // The student stays on the amounts they were given; a fee of another year is put right.
  const keep = plan && !wrong ? { structureId: plan.structureId, name: plan.name ?? "" } : null;
  return {
    fee: keep ?? (own),
    wrongFee: wrong ? (plan.name ?? `${plan.programmeName}, year ${plan.yearNo}, ${plan.yearLabel}`) : null,
    planId: plan?.planId ?? null,
    chosenOn: plan?.chosenOn ?? null,
  };
}

export type StudentPlanPreview = { rows: Array<{ due: string; amount: number; paid: number }>; total: number };

async function applyPlan(
  x: { enrollmentId: number; planId: number; dueDates: string[] | null; actorUserId: number },
  look: boolean,
): Promise<StudentPlanPreview> {
  const now = await loadStudentFee(x.enrollmentId);
  if (!now.fee) throw new Error("No fee is set for this course and year. Set it in Fee Setup first.");
  const fee = now.fee;
  const stop = new Error("preview");
  let seen: StudentPlanPreview = { rows: [], total: 0 };
  try {
    await withTransaction(async (tx) => {
      const r = await assignOrUpdateStudentFeePlan(
        {
          enrollmentId: x.enrollmentId,
          structureId: fee.structureId,
          paymentPlanId: x.planId,
          chosenOn: now.chosenOn,
          dueDates: x.dueDates,
          reason: now.planId ? "Instalments changed" : "Fees given",
          actorUserId: x.actorUserId,
        },
        tx,
      );
      if (!look) return;
      const rows = await tx.select().from(feeInstallment).where(eq(feeInstallment.invoiceId, r.invoiceId)).orderBy(asc(feeInstallment.installmentNo));
      const charges = await tx
        .select({ id: feeCharge.installmentId })
        .from(feeCharge)
        .where(inArray(feeCharge.installmentId, rows.map((i) => i.installmentId)))
        .catch((e: unknown) => {
          if (isMissingTable(e)) return [];
          throw e;
        });
      const charge = new Set(charges.map((c) => c.id));
      seen = {
        rows: rows
          .filter((i) => i.installmentNo <= r.installmentCount && !charge.has(i.installmentId))
          .map((i) => ({ due: i.dueDate, amount: Number(i.amount), paid: Number(i.paidAmount) })),
        total: r.netPayable,
      };
      throw stop;
    });
  } catch (e) {
    if (e !== stop) throw e;
  }
  return seen;
}

/** What the instalments would be: the real change, rolled back. */
export const previewStudentPlan = (x: { enrollmentId: number; planId: number; actorUserId: number }) => applyPlan({ ...x, dueDates: null }, true);
export const saveStudentPlan = (x: { enrollmentId: number; planId: number; dueDates: string[]; actorUserId: number }) => applyPlan(x, false);
