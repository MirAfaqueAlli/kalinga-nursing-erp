import { and, asc, eq, gte, lt, sql } from "drizzle-orm";

import { db } from "@/db";
import { academicYear, batch, enrollment, feeStructure, payment, programme, student } from "@/db/schema";
import { currentOrBilled, getDuesOf } from "@/lib/billing";
import { addDaysIsoUtc } from "@/lib/fee-calc";
import { isFeeSet } from "@/lib/fee-set";
import { hasNoBill, yearsWithoutFees, type FeeRow } from "@/lib/fees-overview-rules";
import { ordinalYear } from "@/lib/batch-rules";
import { rollNoShown } from "@/lib/roll-no";
import { isVoided } from "@/lib/void-payments";

/** Who sees the college's fee figures. */
export const FEES_FIGURES = ["fees.billing.view", "fees.billing.assign", "fees.payment.collect", "fees.report.view"];
/** Who may open the list of students with their fees. */
export const FEES_STUDENTS = ["fees.billing.view", "fees.billing.assign", "fees.payment.collect"];
export const FEES_STUDENTS_PATH = "/fees/students";

/** Every current student, and every earlier year that was billed, with what is paid and owed. */
export async function loadFeeRows(): Promise<FeeRow[]> {
  const rows = await db
    .select({
      enrollmentId: enrollment.enrollmentId,
      studentId: student.studentId,
      name: student.name,
      admissionNo: student.admissionNo,
      rollNo: rollNoShown,
      programmeId: programme.programmeId,
      programmeName: programme.name,
      batchId: batch.batchId,
      batchName: batch.name,
      ayId: academicYear.ayId,
      ayLabel: academicYear.label,
      yearNo: enrollment.yearNo,
      isHosteller: enrollment.isHosteller,
      status: enrollment.status,
    })
    .from(enrollment)
    .innerJoin(student, eq(enrollment.studentId, student.studentId))
    .innerJoin(batch, eq(enrollment.batchId, batch.batchId))
    .innerJoin(programme, eq(batch.programmeId, programme.programmeId))
    .innerJoin(academicYear, eq(enrollment.ayId, academicYear.ayId))
    .where(currentOrBilled())
    .orderBy(asc(student.name), asc(student.studentId), sql`${enrollment.yearNo} DESC`, sql`${enrollment.enrollmentId} DESC`);
  const dues = await getDuesOf(rows.map((r) => r.enrollmentId));
  return rows.map(({ status, ...r }) => {
    const d = dues.get(r.enrollmentId)!;
    return {
      ...r,
      isHosteller: r.isHosteller === 1,
      current: status === "active",
      hasFeePlan: d.hasFeePlan,
      invoiceNo: d.invoiceNo,
      netTotal: d.netTotal,
      totalPaid: d.totalPaid,
      totalDue: d.totalDue,
      overdue: d.overdue,
      nextDate: d.nextDue?.dueDate ?? null,
    };
  });
}

/** Money received from one day to another, both included, less what was paid back. */
export async function collectedBetween(fromIso: string, toIso: string): Promise<{ amount: number; receipts: number }> {
  const [row] = await db
    .select({
      amount: sql<string | null>`SUM(${payment.amount})`,
      receipts: sql<string | null>`SUM(payment.is_reversal = 0 AND NOT ${isVoided()})`,
    })
    .from(payment)
    .where(and(gte(payment.paidOn, `${fromIso} 00:00:00`), lt(payment.paidOn, `${addDaysIsoUtc(toIso, 1)} 00:00:00`)));
  return { amount: Number(row.amount ?? 0), receipts: Number(row.receipts ?? 0) };
}

/** The course, session and year of every fee that has amounts. */
export async function listFeesSet(): Promise<Array<{ programmeId: number; ayId: number; yearNo: number }>> {
  return db
    .select({ programmeId: feeStructure.programmeId, ayId: feeStructure.ayId, yearNo: feeStructure.yearNo })
    .from(feeStructure)
    .where(isFeeSet());
}

/** Years of study with students but no fee, and current students without a bill: the same as on the Fees page. */
export async function countFeesToSet(): Promise<{ years: number; names: string; students: number }> {
  const [rows, set] = await Promise.all([loadFeeRows(), listFeesSet()]);
  const notSet = yearsWithoutFees(rows, set);
  return {
    years: notSet.length,
    names: notSet.map((y) => `${y.programmeName}, ${ordinalYear(y.yearNo)}`).join("; "),
    students: rows.filter(hasNoBill).length,
  };
}
