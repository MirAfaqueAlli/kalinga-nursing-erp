import { hasPermission } from "@/lib/auth/can";
import { and, asc, desc, eq, gt, notExists, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/mysql-core";

import { db } from "@/db";
import { academicYear, cashDayClose, enrollment, invoice, masterValue, payment, receipt, student, userAccount } from "@/db/schema";
import { enteredOnSql, getDuesOf } from "@/lib/billing";
import { groupByStudent, type CounterStudent } from "@/lib/counter-rules";
import { isCounterMoney } from "@/lib/day-close-rules";
import { filterFeeRows } from "@/lib/fees-overview-rules";
import { loadFeeRows } from "@/lib/fees-overview";
import { getMaster } from "@/lib/masters";
import { isVoidKind, type VoidKind } from "@/lib/receipt-rules";
import { paymentModeLabel } from "@/lib/refund-rules";
import { isVoiding } from "@/lib/void-payments";

export const COUNTER_PATH = "/fees/counter";
/** Students shown for one search. */
export const MOST_FOUND = 30;

export async function findForCounter(q: string): Promise<{ list: CounterStudent[]; more: number }> {
  const all = groupByStudent(filterFeeRows(await loadFeeRows(), { q }));
  return { list: all.slice(0, MOST_FOUND), more: Math.max(0, all.length - MOST_FOUND) };
}

export type CounterYear = {
  enrollmentId: number;
  yearNo: number;
  ayLabel: string;
  current: boolean;
  hasFeePlan: boolean;
  billed: boolean;
  due: number;
  overdue: number;
};

/** The years of the student this enrollment belongs to that matter here: the current one and the ones billed. */
export async function listCounterYears(studentId: number): Promise<CounterYear[]> {
  const rows = await db
    .select({ enrollmentId: enrollment.enrollmentId, yearNo: enrollment.yearNo, ayLabel: academicYear.label, status: enrollment.status })
    .from(enrollment)
    .innerJoin(academicYear, eq(enrollment.ayId, academicYear.ayId))
    .where(eq(enrollment.studentId, studentId))
    .orderBy(desc(enrollment.yearNo), desc(enrollment.enrollmentId));
  const dues = await getDuesOf(rows.map((r) => r.enrollmentId));
  return rows.flatMap(({ status, ...r }) => {
    const d = dues.get(r.enrollmentId)!;
    const current = status === "active";
    if (!current && d.invoiceId === null) return [];
    return [{ ...r, current, hasFeePlan: d.hasFeePlan, billed: d.invoiceId !== null, due: d.totalDue, overdue: d.overdue }];
  });
}

/** The first bill of this year of study, and the oldest date a payment for it can have. */
export async function getBillFor(enrollmentId: number): Promise<{ invoiceId: number; earliest: string } | null> {
  const [row] = await db
    .select({ invoiceId: invoice.invoiceId, issuedOn: invoice.issuedOn, startDate: academicYear.startDate })
    .from(invoice)
    .innerJoin(enrollment, eq(invoice.enrollmentId, enrollment.enrollmentId))
    .innerJoin(academicYear, eq(enrollment.ayId, academicYear.ayId))
    .where(eq(invoice.enrollmentId, enrollmentId))
    .orderBy(asc(invoice.invoiceId))
    .limit(1);
  if (!row) return null;
  // Fees of a session may be entered after they were paid, so its first day counts too.
  return { invoiceId: row.invoiceId, earliest: row.startDate && row.startDate < row.issuedOn ? row.startDate : row.issuedOn };
}

/** The ways of paying the college uses, in its own order. */
export async function listPayModes(): Promise<Array<{ code: string; label: string }>> {
  return (await getMaster("payment_mode")).map((m) => ({ code: m.code, label: m.label }));
}

/**
 * Cash is taken and given back only by who runs the fees (the Accountant, who also gives the
 * bills), so all of it stays in one hand. The Exam Cell enters what came by UPI or bank
 * (the college, 2026-12-27).
 */
export const mayHandleCash = (user: { isSuper: boolean; permissions: string[] }) => hasPermission(user, "fees.billing.assign");

/** The ways of paying this person may enter. */
export async function listPayModesFor(user: { isSuper: boolean; permissions: string[] }) {
  const modes = await listPayModes();
  return mayHandleCash(user) ? modes : modes.filter((m) => m.code !== "cash");
}

export type NumberUse = { receiptNo: string | null; name: string; paidOn: string; amount: number };

/** Payments saved before with the same UPI, cheque or other number, leaving out the ones paid back. */
export async function findNumberUses(number: string): Promise<NumberUse[]> {
  const back = alias(payment, "back");
  const rows = await db
    .select({ receiptNo: receipt.receiptNo, name: student.name, paidOn: payment.paidOn, amount: payment.amount })
    .from(payment)
    .innerJoin(invoice, eq(payment.invoiceId, invoice.invoiceId))
    .innerJoin(enrollment, eq(invoice.enrollmentId, enrollment.enrollmentId))
    .innerJoin(student, eq(enrollment.studentId, student.studentId))
    .leftJoin(receipt, eq(receipt.paymentId, payment.paymentId))
    .where(
      and(
        eq(payment.transactionRef, number),
        eq(payment.isReversal, 0),
        gt(payment.amount, "0"),
        notExists(db.select({ x: sql`1` }).from(back).where(eq(back.reversedPaymentId, payment.paymentId))),
      ),
    )
    .orderBy(desc(payment.paymentId))
    .limit(3);
  return rows.map((r) => ({ ...r, amount: Number(r.amount) }));
}

export type CounterEntry = {
  paymentId: number;
  paidOn: string;
  receiptId: number | null;
  receiptNo: string | null;
  name: string;
  enrollmentId: number;
  mode: string;
  modeLabel: string;
  number: string | null;
  amount: number;
  takenBy: string | null;
  /** Cancelled, or its cheque came back: it does not count. */
  voided: VoidKind | null;
};

/** What was typed at the counter on a day, newest first: everybody's, or one person's. */
export async function listCounterDay(date: string, userId: number | null): Promise<CounterEntry[]> {
  const rows = await db
    .select({
      paymentId: payment.paymentId,
      paidOn: payment.paidOn,
      receiptId: receipt.receiptId,
      receiptNo: receipt.receiptNo,
      name: student.name,
      enrollmentId: enrollment.enrollmentId,
      mode: payment.mode,
      label: masterValue.label,
      number: payment.transactionRef,
      amount: payment.amount,
      gatewayStatus: payment.gatewayStatus,
      takenBy: userAccount.username,
      voided: sql<string | null>`(SELECT v.gateway_status FROM payment v WHERE v.reversed_payment_id = payment.payment_id AND v.gateway_status IN ('receipt_cancelled', 'cheque_returned') LIMIT 1)`,
    })
    .from(payment)
    .innerJoin(invoice, eq(payment.invoiceId, invoice.invoiceId))
    .innerJoin(enrollment, eq(invoice.enrollmentId, enrollment.enrollmentId))
    .innerJoin(student, eq(enrollment.studentId, student.studentId))
    .leftJoin(receipt, eq(receipt.paymentId, payment.paymentId))
    .leftJoin(masterValue, eq(payment.modeId, masterValue.valueId))
    .leftJoin(userAccount, eq(payment.receivedByUserId, userAccount.userId))
    .where(and(sql`${enteredOnSql()} = ${date}`, sql`NOT ${isVoiding()}`, userId === null ? undefined : eq(payment.receivedByUserId, userId)))
    .orderBy(desc(payment.paymentId));
  return rows.filter(isCounterMoney).map(({ label, ...r }) => ({
    ...r,
    mode: r.mode ?? "cash",
    modeLabel: paymentModeLabel(r.mode, label),
    amount: Number(r.amount),
    voided: isVoidKind(r.voided) ? r.voided : null,
  }));
}

/** This person already counted and closed the day: nothing more can be taken on it. */
export async function isDayClosed(userId: number, date: string): Promise<boolean> {
  const [row] = await db
    .select({ id: cashDayClose.closeId })
    .from(cashDayClose)
    .where(and(eq(cashDayClose.collectorUserId, userId), eq(cashDayClose.closeDate, date), eq(cashDayClose.status, "closed")))
    .limit(1);
  return Boolean(row);
}
