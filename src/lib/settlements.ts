/**
 * Online settlement reconciliation (flow step 6, online side). Owns `gateway_settlement` and
 * `gateway_settlement_line`. A settlement is one bank credit from the payment gateway; its lines
 * (pasted from the gateway's settlement report) are matched to ERP online payments
 * (`payment.gateway_status = 'paid_online'`) by the gateway order reference or payment reference.
 */

import { and, desc, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";

import type { Tx } from "@/db";
import { db, withTransaction } from "@/db";
import {
  enrollment,
  gatewaySettlement,
  gatewaySettlementLine,
  invoice,
  payment,
  paymentGatewayOrder,
  receipt,
  student,
  userAccount,
} from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import { isDuplicate } from "@/lib/db-errors";
import {
  matchSettlementLines,
  parseSettlementCsv,
  settlementTotals,
  type OnlinePaymentCandidate,
} from "@/lib/day-close-rules";
import { paiseToRupees, toPaise } from "@/lib/fee-calc";
import { todayCollegeIso } from "@/lib/fees";

export class SettlementError extends Error {}

export async function recordSettlement(
  input: {
    gatewayName: string;
    settlementRef: string;
    settledOn: string;
    netPaise: number;
    csvText: string;
    note: string | null;
    actorUserId: number;
  },
  externalTx?: Tx,
): Promise<{ settlementId: number; reconciled: boolean; matched: number; lines: number; differencePaise: number }> {
  const settlementRef = input.settlementRef.trim();
  const gatewayName = input.gatewayName.trim().slice(0, 50) || "gateway";
  if (settlementRef.length < 3 || settlementRef.length > 100) throw new SettlementError("Enter the settlement UTR / id (3–100 characters).");
  if (input.settledOn > todayCollegeIso()) throw new SettlementError("The settlement date cannot be in the future.");
  if (input.netPaise <= 0) throw new SettlementError("Enter the amount credited to the bank.");
  const parsed = parseSettlementCsv(input.csvText);
  if (parsed.errors.length > 0) throw new SettlementError(parsed.errors.slice(0, 5).join(" "));

  const run = async (tx: Tx) => {
    const refs = parsed.rows.map((r) => r.reference);
    const found = await tx
      .select({
        paymentId: payment.paymentId,
        amount: payment.amount,
        transactionRef: payment.transactionRef,
        orderRef: paymentGatewayOrder.gatewayOrderRef,
      })
      .from(payment)
      .leftJoin(paymentGatewayOrder, eq(paymentGatewayOrder.paymentId, payment.paymentId))
      .where(
        and(
          eq(payment.gatewayStatus, "paid_online"),
          or(inArray(payment.transactionRef, refs), inArray(paymentGatewayOrder.gatewayOrderRef, refs)),
        ),
      );
    const ids = found.map((f) => f.paymentId);
    const settled =
      ids.length > 0
        ? new Set(
            (
              await tx
                .select({ paymentId: gatewaySettlementLine.paymentId })
                .from(gatewaySettlementLine)
                .where(inArray(gatewaySettlementLine.paymentId, ids))
            ).map((r) => r.paymentId),
          )
        : new Set<number | null>();
    const candidates: OnlinePaymentCandidate[] = found.map((f) => ({
      paymentId: f.paymentId,
      refs: [f.orderRef ?? "", f.transactionRef ?? ""],
      amountPaise: toPaise(f.amount),
      alreadySettled: settled.has(f.paymentId),
    }));

    const matches = matchSettlementLines(parsed.rows, candidates);
    const totals = settlementTotals(parsed.rows, input.netPaise, matches);

    let settlementId: number;
    try {
      const [ins] = await tx.insert(gatewaySettlement).values({
        gatewayName,
        settlementRef,
        settledOn: input.settledOn,
        grossAmount: paiseToRupees(totals.grossPaise).toFixed(2),
        feeAmount: paiseToRupees(totals.feePaise).toFixed(2),
        taxAmount: paiseToRupees(totals.taxPaise).toFixed(2),
        netAmount: paiseToRupees(input.netPaise).toFixed(2),
        lineCount: parsed.rows.length,
        matchedCount: totals.matchedCount,
        status: totals.reconciled ? "reconciled" : "exceptions",
        note: input.note?.trim().slice(0, 255) || null,
        createdBy: input.actorUserId,
      });
      settlementId = Number(ins.insertId);
    } catch (e) {
      if (isDuplicate(e)) throw new SettlementError(`Settlement ${settlementRef} is already recorded.`);
      throw e;
    }

    await tx.insert(gatewaySettlementLine).values(
      parsed.rows.map((r, i) => ({
        settlementId,
        gatewayRef: r.reference,
        amount: paiseToRupees(r.amountPaise).toFixed(2),
        feeAmount: paiseToRupees(r.feePaise).toFixed(2),
        taxAmount: paiseToRupees(r.taxPaise).toFixed(2),
        paymentId: matches[i].paymentId,
        matchStatus: matches[i].status,
      })),
    );
    await recordAudit(
      {
        userId: input.actorUserId,
        action: "fees.settlement.record",
        entityName: "gateway_settlement",
        entityId: settlementId,
        newValue: {
          gatewayName,
          settlementRef,
          settledOn: input.settledOn,
          lines: parsed.rows.length,
          matched: totals.matchedCount,
          gross: paiseToRupees(totals.grossPaise),
          net: paiseToRupees(input.netPaise),
          difference: paiseToRupees(totals.differencePaise),
        },
      },
      tx,
    );
    return {
      settlementId,
      reconciled: totals.reconciled,
      matched: totals.matchedCount,
      lines: parsed.rows.length,
      differencePaise: totals.differencePaise,
    };
  };
  return externalTx ? run(externalTx) : withTransaction(run);
}

export async function listSettlements(limit = 50) {
  const rows = await db
    .select({ s: gatewaySettlement, createdByName: userAccount.username })
    .from(gatewaySettlement)
    .leftJoin(userAccount, eq(gatewaySettlement.createdBy, userAccount.userId))
    .orderBy(desc(gatewaySettlement.settledOn), desc(gatewaySettlement.settlementId))
    .limit(limit);
  return rows.map(({ s, createdByName }) => ({
    settlementId: s.settlementId,
    gatewayName: s.gatewayName,
    settlementRef: s.settlementRef,
    settledOn: s.settledOn,
    gross: Number(s.grossAmount),
    fee: Number(s.feeAmount),
    tax: Number(s.taxAmount),
    net: Number(s.netAmount),
    difference: paiseToRupees(toPaise(s.netAmount) - (toPaise(s.grossAmount) - toPaise(s.feeAmount) - toPaise(s.taxAmount))),
    lineCount: s.lineCount,
    matchedCount: s.matchedCount,
    status: s.status,
    note: s.note,
    createdByName,
  }));
}

export async function getSettlementLines(settlementId: number) {
  const rows = await db
    .select({
      line: gatewaySettlementLine,
      paymentAmount: payment.amount,
      paidOn: payment.paidOn,
      receiptNo: receipt.receiptNo,
      studentName: student.name,
      enrollmentId: enrollment.enrollmentId,
    })
    .from(gatewaySettlementLine)
    .leftJoin(payment, eq(gatewaySettlementLine.paymentId, payment.paymentId))
    .leftJoin(receipt, eq(receipt.paymentId, payment.paymentId))
    .leftJoin(invoice, eq(payment.invoiceId, invoice.invoiceId))
    .leftJoin(enrollment, eq(invoice.enrollmentId, enrollment.enrollmentId))
    .leftJoin(student, eq(enrollment.studentId, student.studentId))
    .where(eq(gatewaySettlementLine.settlementId, settlementId))
    .orderBy(gatewaySettlementLine.lineId);
  return rows.map((r) => ({
    lineId: r.line.lineId,
    gatewayRef: r.line.gatewayRef,
    amount: Number(r.line.amount),
    fee: Number(r.line.feeAmount),
    tax: Number(r.line.taxAmount),
    matchStatus: r.line.matchStatus,
    paymentId: r.line.paymentId,
    paymentAmount: r.paymentAmount === null ? null : Number(r.paymentAmount),
    paidOn: r.paidOn,
    receiptNo: r.receiptNo,
    studentName: r.studentName,
    enrollmentId: r.enrollmentId,
  }));
}

/** Online payments no settlement has covered yet; `olderThanDays` flags ones that are late. */
export async function listUnsettledOnlinePayments(olderThanDays = 3) {
  const today = todayCollegeIso();
  const cutoff = new Date(`${today}T00:00:00Z`);
  cutoff.setUTCDate(cutoff.getUTCDate() - olderThanDays);
  const cutoffIso = cutoff.toISOString().slice(0, 10);
  const rows = await db
    .select({
      paymentId: payment.paymentId,
      amount: payment.amount,
      paidOn: payment.paidOn,
      transactionRef: payment.transactionRef,
      orderRef: paymentGatewayOrder.gatewayOrderRef,
      gatewayName: paymentGatewayOrder.gatewayName,
      receiptNo: receipt.receiptNo,
      studentName: student.name,
      enrollmentId: enrollment.enrollmentId,
    })
    .from(payment)
    .leftJoin(gatewaySettlementLine, eq(gatewaySettlementLine.paymentId, payment.paymentId))
    .leftJoin(paymentGatewayOrder, eq(paymentGatewayOrder.paymentId, payment.paymentId))
    .leftJoin(receipt, eq(receipt.paymentId, payment.paymentId))
    .innerJoin(invoice, eq(payment.invoiceId, invoice.invoiceId))
    .innerJoin(enrollment, eq(invoice.enrollmentId, enrollment.enrollmentId))
    .innerJoin(student, eq(enrollment.studentId, student.studentId))
    .where(and(eq(payment.gatewayStatus, "paid_online"), isNull(gatewaySettlementLine.lineId)))
    .orderBy(payment.paidOn);
  return rows.map((r) => ({
    ...r,
    amount: Number(r.amount),
    late: r.paidOn.slice(0, 10) < cutoffIso,
  }));
}

/** Count of online payments older than `olderThanDays` with no settlement (for the hub). */
export async function countLateUnsettled(olderThanDays = 3): Promise<number> {
  const today = todayCollegeIso();
  const cutoff = new Date(`${today}T00:00:00Z`);
  cutoff.setUTCDate(cutoff.getUTCDate() - olderThanDays);
  const [row] = await db
    .select({ n: sql<number>`COUNT(*)` })
    .from(payment)
    .leftJoin(gatewaySettlementLine, eq(gatewaySettlementLine.paymentId, payment.paymentId))
    .where(
      and(
        eq(payment.gatewayStatus, "paid_online"),
        isNull(gatewaySettlementLine.lineId),
        lt(payment.paidOn, `${cutoff.toISOString().slice(0, 10)} 00:00:00`),
      ),
    );
  return Number(row?.n ?? 0);
}
