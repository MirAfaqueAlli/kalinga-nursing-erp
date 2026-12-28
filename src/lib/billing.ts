import { and, asc, desc, eq, inArray, lte, notInArray, or, sql } from "drizzle-orm";

import type { Tx } from "@/db";
import { db, withTransaction } from "@/db";
import {
  academicYear,
  auditLog,
  batch,
  billingSequence,
  concession,
  enrollment,
  feeCharge,
  feeHead,
  feeInstallment,
  feeStructure,
  feeStructureItem,
  institution,
  invoice,
  invoiceLine,
  masterValue,
  messageTemplate,
  payment,
  paymentDetail,
  paymentGatewayOrder,
  paymentPlan,
  programme,
  receipt,
  receiptCancel,
  refund,
  section,
  staff,
  student,
  studentFeePlan,
  userAccount,
} from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import type { PaymentPart } from "@/lib/counter-rules";
import { isMissingTable } from "@/lib/db-errors";
import {
  allocatePaymentOldestFirst,
  amountToIndianWords,
  calculateApplicableLateFine,
  deriveInstallmentStatus,
  formatInvoiceNumber,
  formatReceiptNumber,
  planLateFineWaiver,
  reconcileInstallmentSchedule,
  type InstallmentStatus,
  type LateFeeRuleInput,
} from "@/lib/billing-math";
import { dueDatesProblem, fillPaid, spreadBill, type Slot } from "@/lib/bill-schedule";
import { bucketOfLine } from "@/lib/fee-report-rules";
import { findFee, getDefaultPlan, getLateFineRule } from "@/lib/fee-set";
import { computeFeePlanBreakdown, paiseToRupees, toPaise, toSignedPaise } from "@/lib/fee-calc";
import { calculateFeePlan, collegeTime, getFeeDueSettings, todayCollegeIso } from "@/lib/fees";
import { getStaffByUserId } from "@/lib/leave";
import { isValidIsoDate } from "@/lib/leave-rules";
import { getMaster } from "@/lib/masters";
import { dispatchOutboxIds, queueMessage } from "@/lib/messaging/outbox";
import { savePaymentHeads } from "@/lib/payment-heads";
import { getPaymentGateway, isOnlinePaymentOn, ONLINE_PAYMENT_OFF } from "@/lib/payment-gateway";
import { assertCounterDayOpenTx } from "@/lib/day-close";
import { CREDIT_TRANSFER_MODE, creditBalancePaise, paymentModeLabel } from "@/lib/refund-rules";
import { rupees } from "@/lib/fees-overview-rules";
import { isVoidKind, type VoidKind } from "@/lib/receipt-rules";
import { rollNoShown } from "@/lib/roll-no";
import { getSetting } from "@/lib/settings";

// ---- Public Service Types ---------------------------------------------------

export type EnrollmentDuesResult = {
  enrollmentId: number;
  hasFeePlan: boolean;
  invoiceId: number | null;
  invoiceNo: string | null;
  totalAmount: number;
  discountAmount: number;
  fineAmount: number;
  netTotal: number;
  totalPaid: number;
  totalDue: number;
  /** Paid beyond the bill (e.g. a discount given after payment): owed back to the student. */
  creditBalance: number;
  overdue: number;
  nextDue: {
    installmentId: number;
    installmentNo: number;
    dueDate: string;
    amount: number;
    paidAmount: number;
    amountDue: number;
    status: InstallmentStatus;
  } | null;
  status: string;
  currency: "INR";
};

export type StudentFeeAccountDTO = {
  enrollment: {
    enrollmentId: number;
    studentId: number;
    admissionNo: string;
    rollNo: string | null;
    studentName: string;
    studentEmail: string | null;
    studentPhone: string | null;
    programmeId: number;
    programmeName: string;
    batchId: number;
    batchName: string;
    ayId: number;
    ayLabel: string;
    sectionName: string | null;
    yearNo: number;
    isHosteller: boolean;
    categoryId: number | null;
  };
  assignedPlan: {
    id: number;
    structureId: number;
    structureName: string;
    paymentPlanId: number;
    paymentPlanName: string;
    chosenOn: string;
  } | null;
  invoice: {
    invoiceId: number;
    invoiceNo: string;
    issuedOn: string;
    dueDate: string | null;
    totalAmount: number;
    discountAmount: number;
    fineAmount: number;
    netTotal: number;
    totalPaid: number;
    balanceDue: number;
    status: string;
  } | null;
  lines: Array<{
    lineId: number;
    headId: number | null;
    headName: string | null;
    description: string;
    amount: number;
    source: string;
    /** The discount, award or record of another section behind the line. */
    referenceId: number | null;
  }>;
  installments: Array<{
    /** The extra charge it is for; null for a part of the year's fees. */
    chargeName: string | null;
    chargeLineId: number | null;
    installmentId: number;
    installmentNo: number;
    dueDate: string;
    amount: number;
    paidAmount: number;
    balanceDue: number;
    waivedFine: number;
    status: InstallmentStatus;
  }>;
  concessions: Array<{
    concessionId: number;
    headId: number | null;
    headName: string | null;
    amount: number;
    reason: string | null;
    isActive: boolean;
    createdAt: string;
  }>;
  payments: Array<{
    paymentId: number;
    amount: number;
    mode: string | null;
    modeLabel: string | null;
    transactionRef: string | null;
    paidOn: string;
    receivedByName: string | null;
    gatewayStatus: string | null;
    isReversal: boolean;
    reversedPaymentId: number | null;
    notes: string | null;
    receiptId: number | null;
    receiptNo: string | null;
    reprintCount: number;
    refundedAmount: number;
    /** The receipt was cancelled or its cheque came back; also on the row that took the money off. */
    voided: VoidKind | null;
  }>;
  refunds: Array<{
    refundId: number;
    paymentId: number;
    kind: string;
    amount: number;
    reason: string | null;
    status: string;
    processedOn: string | null;
    decisionNote: string | null;
    createdAt: string;
  }>;
  dues: EnrollmentDuesResult;
  applicableLateFine: {
    /** Fine accrued but not yet posted (the daily job has not run today). */
    totalFine: number;
    /** Fine already posted and still unpaid: included in dues, and what a waiver removes. */
    postedUnpaidFine: number;
    postedUnpaidByInstallment: Record<number, number>;
    breakdown: Array<{
      installmentNo: number;
      dueDate: string;
      overdueDays: number;
      chargeableDays: number;
      fineAmount: number;
    }>;
  };
};

export type ReceiptPrintDTO = {
  receiptId: number;
  receiptNo: string;
  issuedOn: string;
  reprintCount: number;
  lastReprintedAt: string | null;
  paymentId: number;
  amount: number;
  amountInWords: string;
  modeCode: string;
  modeLabel: string;
  transactionRef: string | null;
  paidOn: string;
  receivedByName: string;
  gatewayStatus: string | null;
  institution: {
    name: string;
    address: string | null;
    phone: string | null;
    email: string | null;
    councilCode: string | null;
    logoUrl: string | null;
    website: string | null;
    universityAffiliation: string | null;
  };
  student: {
    studentId: number;
    enrollmentId: number;
    name: string;
    admissionNo: string;
    rollNo: string | null;
    programmeName: string;
    batchName: string;
    yearNo: number;
    ayLabel: string;
    isHosteller: boolean;
  };
  invoice: {
    invoiceId: number;
    invoiceNo: string;
  };
  /** The instalments it paid; null for a payment from before they were kept. */
  parts: PaymentPart[] | null;
  /** What was left to pay right after this payment. */
  balanceAfter: number;
  bankName: string | null;
  chequeDate: string | null;
  /** The day it was typed; differs from the date of a payment entered later. */
  enteredOn: string;
  receivedByUserId: number | null;
  voided: { kind: VoidKind; on: string; reason: string | null; by: string | null } | null;
  /** Refunds paid out of this payment. */
  givenBack: { amount: number; on: string } | null;
};

// ---- Atomic Sequence Allocation (No Gaps / No Reuse) -----------------------

export async function allocateSequentialBillingNumber(
  params: {
    kind: "receipt" | "invoice";
    ayId: number;
    ayLabel: string;
  },
  tx: Tx,
): Promise<{ seq: number; formatted: string }> {
  const seqKey = `${params.kind}:${params.ayId}`;

  await tx.execute(
    sql`INSERT IGNORE INTO billing_sequence (seq_key, ay_id, last_seq) VALUES (${seqKey}, ${params.ayId}, 0)`,
  );

  const lockedRes = await tx.execute(
    sql`SELECT last_seq FROM billing_sequence WHERE seq_key = ${seqKey} FOR UPDATE`,
  );
  const rows = (lockedRes[0] as unknown as Array<{ last_seq: number }>) ?? [];
  let currentSeq = Number(rows[0]?.last_seq ?? 0);

  if (currentSeq === 0) {
    if (params.kind === "receipt") {
      const cntRes = await tx.execute(
        sql`SELECT COUNT(*) AS cnt FROM receipt WHERE ay_id = ${params.ayId}`,
      );
      const cntRows = (cntRes[0] as unknown as Array<{ cnt: number }>) ?? [];
      currentSeq = Number(cntRows[0]?.cnt ?? 0);
    } else {
      const cntRes = await tx.execute(
        sql`SELECT COUNT(*) AS cnt FROM invoice WHERE ay_id = ${params.ayId}`,
      );
      const cntRows = (cntRes[0] as unknown as Array<{ cnt: number }>) ?? [];
      currentSeq = Number(cntRows[0]?.cnt ?? 0);
    }
  }

  const nextSeq = currentSeq + 1;
  await tx
    .update(billingSequence)
    .set({ lastSeq: nextSeq })
    .where(eq(billingSequence.seqKey, seqKey));

  const yearMatch = params.ayLabel.match(/\d{4}/);
  const calYear = yearMatch ? Number(yearMatch[0]) : new Date().getFullYear();

  if (params.kind === "receipt") {
    const pattern = await getSetting<string>(
      "numbering.receipt_no_pattern",
      "RCP-{AY}-{SEQ5}",
    );
    return {
      seq: nextSeq,
      formatted: formatReceiptNumber(pattern, {
        ayLabel: params.ayLabel,
        year: calYear,
        seq: nextSeq,
      }),
    };
  }

  return {
    seq: nextSeq,
    formatted: formatInvoiceNumber({
      ayLabel: params.ayLabel,
      year: calYear,
      seq: nextSeq,
    }),
  };
}

// ---- Core Ledger Reconcilers ------------------------------------------------

async function loadActiveLateFeeRuleInputs(tx: Pick<Tx, "select">): Promise<LateFeeRuleInput[]> {
  const r = await getLateFineRule(tx);
  return r
    ? [{ ruleId: r.ruleId, headId: null, afterDays: r.afterDays, finePerDayRupees: r.perDay, maxFineRupees: r.most, isActive: true, fromIso: r.from }]
    : [];
}

// ---- Late fine accrual & waiver (shared by the daily job and the counter) -----

export type LateFineAccrual = {
  addedPaise: number;
  items: Array<{ installmentId: number; installmentNo: number; addedPaise: number; overdueDays: number }>;
};

/**
 * Posts any late fine not yet billed on the invoice's overdue installments as of `asOfDateIso`.
 * One running `late_fine` invoice line per installment (reference_id = installment_id) grows
 * each day up to the rule's cap; the installment's amount and `fine_billed` grow with it.
 * Idempotent for a given date. The caller holds the invoice lock and calls
 * `syncInvoiceFinancialsTx` afterwards.
 */
export async function accrueLateFinesTx(
  invoiceId: number,
  asOfDateIso: string,
  tx: Tx,
): Promise<LateFineAccrual> {
  const [instRows, lineRows, rules] = await Promise.all([
    tx
      .select()
      .from(feeInstallment)
      .where(eq(feeInstallment.invoiceId, invoiceId))
      .orderBy(asc(feeInstallment.installmentNo)),
    tx
      .select()
      .from(invoiceLine)
      .where(and(eq(invoiceLine.invoiceId, invoiceId), eq(invoiceLine.isActive, 1))),
    loadActiveLateFeeRuleInputs(tx),
  ]);

  const evalRes = calculateApplicableLateFine({
    installments: instRows.map((i) => ({
      installmentNo: i.installmentNo,
      dueDate: i.dueDate,
      amountPaise: toPaise(i.amount),
      paidPaise: toPaise(i.paidAmount),
      waivedFinePaise: toPaise(i.waivedFine),
      billedFinePaise: toPaise(i.fineBilled),
      status: i.status as InstallmentStatus,
    })),
    rules,
    invoiceHeadIds: lineRows.map((l) => l.headId),
    asOfDateIso,
  });

  const result: LateFineAccrual = { addedPaise: 0, items: [] };
  for (const item of evalRes.breakdown) {
    const inst = instRows.find((r) => r.installmentNo === item.installmentNo);
    if (!inst || item.finePaise <= 0) continue;

    const newBilledPaise = toPaise(inst.fineBilled) + item.finePaise;
    const newAmountPaise = toPaise(inst.amount) + item.finePaise;
    const description = `Late fee fine: installment #${inst.installmentNo} (due ${inst.dueDate}, ${item.overdueDays} days overdue on ${asOfDateIso})`;

    // The running accrual line is the positive late_fine line for this installment.
    const accrualLine = lineRows.find(
      (l) =>
        l.source === "late_fine" &&
        l.referenceId === inst.installmentId &&
        toPaise(l.amount) > 0,
    );
    if (accrualLine) {
      await tx
        .update(invoiceLine)
        .set({
          amount: paiseToRupees(toPaise(accrualLine.amount) + item.finePaise).toFixed(2),
          description,
        })
        .where(eq(invoiceLine.lineId, accrualLine.lineId));
    } else {
      await tx.insert(invoiceLine).values({
        invoiceId,
        headId: null,
        description,
        amount: paiseToRupees(item.finePaise).toFixed(2),
        source: "late_fine",
        referenceId: inst.installmentId,
        isActive: 1,
      });
    }

    await tx
      .update(feeInstallment)
      .set({
        amount: paiseToRupees(newAmountPaise).toFixed(2),
        fineBilled: paiseToRupees(newBilledPaise).toFixed(2),
        status: deriveInstallmentStatus({
          amountPaise: newAmountPaise,
          paidPaise: toPaise(inst.paidAmount),
          dueDate: inst.dueDate,
          asOfDateIso,
          currentStatus: inst.status as InstallmentStatus,
        }),
      })
      .where(eq(feeInstallment.installmentId, inst.installmentId));

    result.addedPaise += item.finePaise;
    result.items.push({
      installmentId: inst.installmentId,
      installmentNo: inst.installmentNo,
      addedPaise: item.finePaise,
      overdueDays: item.overdueDays,
    });
  }
  return result;
}

/**
 * Waives the posted, unpaid late fine on every installment of the invoice: a negative
 * `late_fine` line per installment, installment amount reduced, `waived_fine` raised.
 * The caller holds the invoice lock, checks permission and the setting, and syncs afterwards.
 */
export async function waiveOutstandingLateFinesTx(
  params: { invoiceId: number; reason: string; actorUserId: number | null; asOfDateIso: string },
  tx: Tx,
): Promise<{ waivedPaise: number }> {
  const instRows = await tx
    .select()
    .from(feeInstallment)
    .where(eq(feeInstallment.invoiceId, params.invoiceId))
    .orderBy(asc(feeInstallment.installmentNo));

  const plan = planLateFineWaiver(
    instRows.map((i) => ({
      installmentId: i.installmentId,
      amountPaise: toPaise(i.amount),
      paidPaise: toPaise(i.paidAmount),
      billedFinePaise: toPaise(i.fineBilled),
      waivedFinePaise: toPaise(i.waivedFine),
      status: i.status as InstallmentStatus,
    })),
  );

  for (const item of plan.items) {
    const inst = instRows.find((r) => r.installmentId === item.installmentId);
    if (!inst) continue;
    const newAmountPaise = toPaise(inst.amount) - item.waivePaise;
    await tx.insert(invoiceLine).values({
      invoiceId: params.invoiceId,
      headId: null,
      description: `Late fine waived: installment #${inst.installmentNo} (${params.reason})`.slice(0, 255),
      amount: paiseToRupees(-item.waivePaise).toFixed(2),
      source: "late_fine",
      referenceId: inst.installmentId,
      isActive: 1,
    });
    await tx
      .update(feeInstallment)
      .set({
        amount: paiseToRupees(newAmountPaise).toFixed(2),
        waivedFine: paiseToRupees(toPaise(inst.waivedFine) + item.waivePaise).toFixed(2),
        status: deriveInstallmentStatus({
          amountPaise: newAmountPaise,
          paidPaise: toPaise(inst.paidAmount),
          dueDate: inst.dueDate,
          asOfDateIso: params.asOfDateIso,
          currentStatus: inst.status as InstallmentStatus,
        }),
      })
      .where(eq(feeInstallment.installmentId, inst.installmentId));
  }

  if (plan.totalPaise > 0) {
    await recordAudit(
      {
        userId: params.actorUserId,
        action: "fees.fine.waive",
        entityName: "invoice",
        entityId: params.invoiceId,
        newValue: {
          waivedAmount: paiseToRupees(plan.totalPaise),
          installments: plan.items.map((i) => ({
            installmentId: i.installmentId,
            amount: paiseToRupees(i.waivePaise),
          })),
          reason: params.reason,
        },
      },
      tx,
    );
  }
  return { waivedPaise: plan.totalPaise };
}

/**
 * Daily job: posts late fines on every invoice with an unpaid installment past its due date.
 * Safe to run more than once a day. Run it before the fee reminders so reminders show the fine.
 */
export async function runDailyLateFees(params: {
  asOfDateIso?: string;
  actorUserId?: number | null;
}): Promise<{
  asOfDate: string;
  invoicesChecked: number;
  invoicesFined: number;
  totalFineAdded: number;
  failures: Array<{ invoiceId: number; error: string }>;
}> {
  const asOfDateIso = params.asOfDateIso ?? todayCollegeIso();
  if (!(await getLateFineRule())) return { asOfDate: asOfDateIso, invoicesChecked: 0, invoicesFined: 0, totalFineAdded: 0, failures: [] };

  const candidates = await db
    .selectDistinct({ invoiceId: feeInstallment.invoiceId })
    .from(feeInstallment)
    .where(
      and(
        notInArray(feeInstallment.status, ["paid", "waived"]),
        sql`${feeInstallment.amount} > ${feeInstallment.paidAmount}`,
        sql`${feeInstallment.dueDate} < ${asOfDateIso}`,
      ),
    );

  let invoicesFined = 0;
  let totalAddedPaise = 0;
  const failures: Array<{ invoiceId: number; error: string }> = [];

  for (const { invoiceId } of candidates) {
    try {
      const added = await withTransaction(async (tx) => {
        await tx.execute(
          sql`SELECT invoice_id FROM invoice WHERE invoice_id = ${invoiceId} FOR UPDATE`,
        );
        const accrual = await accrueLateFinesTx(invoiceId, asOfDateIso, tx);
        if (accrual.addedPaise > 0) {
          await syncInvoiceFinancialsTx(invoiceId, tx, asOfDateIso);
          await recordAudit(
            {
              userId: params.actorUserId ?? null,
              action: "fees.late_fee.accrue",
              entityName: "invoice",
              entityId: invoiceId,
              newValue: {
                asOfDate: asOfDateIso,
                added: paiseToRupees(accrual.addedPaise),
                installments: accrual.items.map((i) => ({
                  installmentNo: i.installmentNo,
                  added: paiseToRupees(i.addedPaise),
                  overdueDays: i.overdueDays,
                })),
              },
            },
            tx,
          );
        }
        return accrual.addedPaise;
      });
      if (added > 0) {
        invoicesFined += 1;
        totalAddedPaise += added;
      }
    } catch (e) {
      failures.push({ invoiceId, error: e instanceof Error ? e.message : String(e) });
    }
  }

  const summary = {
    asOfDate: asOfDateIso,
    invoicesChecked: candidates.length,
    invoicesFined,
    totalFineAdded: paiseToRupees(totalAddedPaise),
    failures,
  };

  await recordAudit({
    userId: params.actorUserId ?? null,
    action: "fees.late_fee.run",
    entityName: "late_fee_rule",
    entityId: asOfDateIso,
    newValue: summary,
  });

  return summary;
}

/** The latest daily late-fee run (from the audit log). */
export async function getLastLateFeeRun(): Promise<{
  occurredAt: string;
  byUserId: number | null;
  summary: { asOfDate?: string; invoicesChecked?: number; invoicesFined?: number; totalFineAdded?: number; failures?: unknown[] };
} | null> {
  const rows = await db
    .select({ occurredAt: auditLog.occurredAt, userId: auditLog.userId, newValue: auditLog.newValue })
    .from(auditLog)
    .where(eq(auditLog.action, "fees.late_fee.run"))
    .orderBy(desc(auditLog.logId))
    .limit(1);
  if (rows.length === 0) return null;
  const raw = rows[0].newValue;
  const summary = (typeof raw === "string" ? JSON.parse(raw) : raw) ?? {};
  return { occurredAt: rows[0].occurredAt, byUserId: rows[0].userId, summary };
}

async function getActiveDiscountTotalPaiseTx(enrollmentId: number, tx: Tx): Promise<number> {
  const conRows = await tx
    .select({ amount: concession.amount })
    .from(concession)
    .where(and(eq(concession.enrollmentId, enrollmentId), eq(concession.isActive, 1)));

  let total = 0;
  for (const c of conRows) total += toPaise(c.amount);
  return total;
}

export async function syncInvoiceFinancialsTx(
  invoiceId: number,
  tx: Tx,
  asOfDateIso = todayCollegeIso(),
): Promise<{
  totalAmountPaise: number;
  discountAmountPaise: number;
  fineAmountPaise: number;
  netPayablePaise: number;
  totalPaidPaise: number;
  status: string;
}> {
  const [invRows, lineRows, payRows, instRows] = await Promise.all([
    tx.select().from(invoice).where(eq(invoice.invoiceId, invoiceId)).limit(1),
    tx
      .select()
      .from(invoiceLine)
      .where(and(eq(invoiceLine.invoiceId, invoiceId), eq(invoiceLine.isActive, 1))),
    tx.select({ amount: payment.amount }).from(payment).where(eq(payment.invoiceId, invoiceId)),
    tx
      .select()
      .from(feeInstallment)
      .where(eq(feeInstallment.invoiceId, invoiceId))
      .orderBy(asc(feeInstallment.installmentNo)),
  ]);

  if (invRows.length === 0) throw new Error("Invoice not found.");
  const inv = invRows[0];

  let baseAndExtrasPaise = 0;
  let finePaise = 0;
  for (const ln of lineRows) {
    if (ln.source === "late_fine") {
      finePaise += toSignedPaise(ln.amount);
    } else if (ln.source !== "concession") {
      baseAndExtrasPaise += toSignedPaise(ln.amount);
    }
  }

  const discountPaise = await getActiveDiscountTotalPaiseTx(inv.enrollmentId, tx);

  let totalPaidPaise = 0;
  for (const p of payRows) {
    totalPaidPaise += Math.round(Number(p.amount) * 100);
  }
  totalPaidPaise = Math.max(0, totalPaidPaise);

  const netPayablePaise = Math.max(0, baseAndExtrasPaise - discountPaise + finePaise);

  for (const inst of instRows) {
    if (inst.status === "waived" && toPaise(inst.amount) === 0) continue;
    const derived = deriveInstallmentStatus({
      amountPaise: toPaise(inst.amount),
      paidPaise: toPaise(inst.paidAmount),
      dueDate: inst.dueDate,
      asOfDateIso,
      currentStatus: inst.status as InstallmentStatus,
    });
    if (derived !== inst.status) {
      await tx
        .update(feeInstallment)
        .set({ status: derived })
        .where(eq(feeInstallment.installmentId, inst.installmentId));
    }
  }

  const activeUnpaidDueDates = instRows
    .filter(
      (i) =>
        !(i.status === "waived" && toPaise(i.amount) === 0) &&
        toPaise(i.amount) > toPaise(i.paidAmount),
    )
    .map((i) => i.dueDate)
    .sort();
  const nextDueDate = activeUnpaidDueDates[0] ?? inv.dueDate;

  let status = "unpaid";
  if (netPayablePaise === 0 || totalPaidPaise >= netPayablePaise) {
    status = "paid";
  } else if (totalPaidPaise > 0) {
    status = "partial";
  } else if (nextDueDate && nextDueDate < asOfDateIso) {
    status = "overdue";
  }

  await tx
    .update(invoice)
    .set({
      totalAmount: paiseToRupees(baseAndExtrasPaise).toFixed(2),
      discountAmount: paiseToRupees(discountPaise).toFixed(2),
      fineAmount: paiseToRupees(finePaise).toFixed(2),
      dueDate: nextDueDate,
      status,
    })
    .where(eq(invoice.invoiceId, invoiceId));

  return {
    totalAmountPaise: baseAndExtrasPaise,
    discountAmountPaise: discountPaise,
    fineAmountPaise: finePaise,
    netPayablePaise,
    totalPaidPaise,
    status,
  };
}

/** Extra charges with an instalment of their own, by instalment. Empty before migration 72. */
async function listChargesTx(
  invoiceId: number,
  tx: Pick<Tx, "select">,
): Promise<Map<number, { lineId: number; bucket: string; description: string; amountPaise: number; active: boolean }>> {
  try {
    const rows = await tx
      .select({
        installmentId: feeCharge.installmentId,
        lineId: invoiceLine.lineId,
        headId: invoiceLine.headId,
        source: invoiceLine.source,
        description: invoiceLine.description,
        amount: invoiceLine.amount,
        isActive: invoiceLine.isActive,
      })
      .from(feeCharge)
      .innerJoin(invoiceLine, eq(feeCharge.lineId, invoiceLine.lineId))
      .where(eq(invoiceLine.invoiceId, invoiceId));
    return new Map(
      rows.map((r) => [
        r.installmentId,
        { lineId: r.lineId, bucket: bucketOfLine(r) ?? "other", description: r.description ?? "Charge", amountPaise: toPaise(r.amount), active: r.isActive === 1 },
      ]),
    );
  } catch (e) {
    if (isMissingTable(e)) return new Map();
    throw e;
  }
}

/** The year's fees as they stand on the bill, split over the instalments of the payment plan. */
async function planSlotsTx(params: { invoiceId: number; paymentPlanId: number; chosenOn: string }, tx: Tx): Promise<Slot[]> {
  const [lines, planRows, ayRows, settings] = await Promise.all([
    tx
      .select({ lineId: invoiceLine.lineId, amount: invoiceLine.amount, isOneTime: feeStructureItem.isOneTime })
      .from(invoiceLine)
      .leftJoin(feeStructureItem, eq(invoiceLine.referenceId, feeStructureItem.itemId))
      .where(and(eq(invoiceLine.invoiceId, params.invoiceId), eq(invoiceLine.source, "structure"), eq(invoiceLine.isActive, 1))),
    tx.select().from(paymentPlan).where(eq(paymentPlan.planId, params.paymentPlanId)).limit(1),
    tx
      .select({ startDate: academicYear.startDate, endDate: academicYear.endDate })
      .from(invoice)
      .innerJoin(enrollment, eq(invoice.enrollmentId, enrollment.enrollmentId))
      .innerJoin(academicYear, eq(enrollment.ayId, academicYear.ayId))
      .where(eq(invoice.invoiceId, params.invoiceId))
      .limit(1),
    getFeeDueSettings(),
  ]);
  if (planRows.length === 0) throw new Error("The payment plan of this bill was not found.");
  return computeFeePlanBreakdown({
    items: lines.map((l) => ({
      itemId: l.lineId,
      headId: 0,
      headName: "",
      appliesTo: "all" as const,
      isRefundable: false,
      amount: Number(l.amount),
      isOneTime: l.isOneTime === 1,
      isActive: true,
    })),
    isHosteller: false,
    plan: {
      planId: planRows[0].planId,
      name: planRows[0].name,
      monthsPerInstallment: planRows[0].monthsPerInstallment,
      installmentsPerYear: planRows[0].installmentsPerYear,
    },
    startDate: params.chosenOn,
    academicYearStartDate: ayRows[0]?.startDate ?? null,
    academicYearEndDate: ayRows[0]?.endDate ?? null,
    firstDueRule: settings.firstDueRule,
    dueDayOfMonth: settings.dueDayOfMonth,
  }).installments.map((i) => ({ installmentNo: i.installmentNo, dueDate: i.dueDate, amountPaise: i.amountPaise }));
}

/**
 * Works out the instalments of a bill again from what is on it: the year's fees, extra
 * charges, late fines and discounts. What was paid on an instalment stays.
 */
async function rebuildInvoiceScheduleFromSourcesTx(
  params: {
    invoiceId: number;
    enrollmentId: number;
    /** Null: a bill without a payment plan (only extra charges). */
    plan: { paymentPlanId: number; chosenOn: string } | null;
    /** Last dates chosen by hand. */
    dueDates?: readonly string[] | null;
    /** The dates now on the instalments stay. */
    keepDates: boolean;
    /** The instalments themselves are new: what was paid fills them again from the oldest on. */
    refill?: boolean;
    asOfDateIso?: string;
  },
  tx: Tx,
): Promise<void> {
  const asOfDateIso = params.asOfDateIso ?? todayCollegeIso();
  const loadRows = () =>
    tx.select().from(feeInstallment).where(eq(feeInstallment.invoiceId, params.invoiceId)).orderBy(asc(feeInstallment.installmentNo));

  const [planned, lines, charges, discount, firstRows] = await Promise.all([
    params.plan ? planSlotsTx({ invoiceId: params.invoiceId, ...params.plan }, tx) : null,
    tx.select().from(invoiceLine).where(and(eq(invoiceLine.invoiceId, params.invoiceId), eq(invoiceLine.isActive, 1))),
    listChargesTx(params.invoiceId, tx),
    getActiveDiscountTotalPaiseTx(params.enrollmentId, tx),
    loadRows(),
  ]);
  let rows = firstRows;

  // A longer plan needs the numbers after the old one: charges move up.
  if (planned) {
    let next = Math.max(planned.length, ...rows.map((r) => r.installmentNo)) + 1;
    const inTheWay = rows.filter((r) => charges.has(r.installmentId) && r.installmentNo <= planned.length);
    for (const r of inTheWay) {
      await tx.update(feeInstallment).set({ installmentNo: next++ }).where(eq(feeInstallment.installmentId, r.installmentId));
    }
    if (inTheWay.length > 0) rows = await loadRows();
  }

  const noOf = new Map(rows.map((r) => [r.installmentId, r.installmentNo]));
  const fines = new Map<number, number>();
  let loose = 0;
  for (const l of lines) {
    if (l.source === "late_fine") {
      // 0: its instalment is not known, so it stays with the rest of the bill.
      const no = (l.referenceId !== null && noOf.get(l.referenceId)) || 0;
      fines.set(no, (fines.get(no) ?? 0) + toSignedPaise(l.amount));
    } else if (l.source === "extra_charge" || l.source === "adjustment") {
      loose += toSignedPaise(l.amount);
    }
  }
  const chargeSlots: Slot[] = [];
  for (const r of rows) {
    const c = charges.get(r.installmentId);
    if (!c?.active) continue;
    chargeSlots.push({ installmentNo: r.installmentNo, dueDate: r.dueDate, amountPaise: c.amountPaise });
    loose -= c.amountPaise;
  }

  const own = rows.filter((r) => !charges.has(r.installmentId) && !(r.status === "waived" && toPaise(r.amount) === 0));
  let slots: Slot[];
  if (planned) {
    const old = new Map(own.map((r) => [r.installmentNo, r.dueDate]));
    slots = planned.map((x, i) => ({
      ...x,
      dueDate: params.dueDates?.[i] ?? (params.keepDates ? old.get(x.installmentNo) : undefined) ?? x.dueDate,
    }));
  } else {
    slots = own.map((r) => ({
      installmentNo: r.installmentNo,
      dueDate: r.dueDate,
      amountPaise: Math.max(0, toPaise(r.amount) - (fines.get(r.installmentNo) ?? 0)),
    }));
    // The instalments show the bill less its old discounts: bring them back to the whole bill.
    const fees = lines.filter((l) => l.source === "structure").reduce((n, l) => n + toSignedPaise(l.amount), 0);
    loose += fees - slots.reduce((n, x) => n + x.amountPaise, 0);
  }

  const existingByNo = new Map(
    rows.map((r) => [
      r.installmentNo,
      { installmentId: r.installmentId, dueDate: r.dueDate, paidPaise: toPaise(r.paidAmount), status: r.status as InstallmentStatus },
    ]),
  );
  const chargeNos = new Set(rows.filter((r) => charges.has(r.installmentId)).map((r) => r.installmentNo));
  const refill = Boolean(params.refill && planned);
  let targetSlots = spreadBill({
    plan: slots,
    charges: chargeSlots,
    fines,
    loose,
    discount,
    paid: new Map([...existingByNo].map(([no, x]) => [no, refill && !chargeNos.has(no) ? 0 : x.paidPaise])),
  });
  const paidByNo = new Map(existingByNo);
  if (refill) {
    const paidOnPlan = [...existingByNo].reduce((n, [no, x]) => n + (chargeNos.has(no) ? 0 : x.paidPaise), 0);
    const filled = fillPaid(targetSlots.filter((x) => !chargeNos.has(x.installmentNo)), paidOnPlan);
    targetSlots = [...filled, ...targetSlots.filter((x) => chargeNos.has(x.installmentNo))];
    for (const [no, x] of existingByNo) if (!chargeNos.has(no)) x.paidPaise = 0;
    for (const x of filled) {
      const ex = existingByNo.get(x.installmentNo);
      if (ex) ex.paidPaise = x.paidPaise;
      else paidByNo.set(x.installmentNo, { installmentId: 0, dueDate: x.dueDate, paidPaise: x.paidPaise, status: "due" });
    }
  }
  const reconciled = reconcileInstallmentSchedule({ targetSlots, existingByNo: paidByNo, asOfDateIso });

  const touchedNos = new Set<number>();
  for (const slot of reconciled) {
    touchedNos.add(slot.installmentNo);
    const ex = existingByNo.get(slot.installmentNo);
    const amtStr = paiseToRupees(slot.amountPaise).toFixed(2);
    if (ex) {
      await tx
        .update(feeInstallment)
        .set({
          dueDate: slot.dueDate,
          amount: amtStr,
          status: slot.status,
          ...(refill ? { paidAmount: paiseToRupees(ex.paidPaise).toFixed(2) } : {}),
        })
        .where(eq(feeInstallment.installmentId, ex.installmentId));
    } else {
      await tx.insert(feeInstallment).values({
        enrollmentId: params.enrollmentId,
        invoiceId: params.invoiceId,
        installmentNo: slot.installmentNo,
        dueDate: slot.dueDate,
        amount: amtStr,
        paidAmount: paiseToRupees(slot.paidPaise).toFixed(2),
        waivedFine: "0.00",
        status: slot.status,
      });
    }
  }

  // Zero out / waive any leftover unpaid installment slots (never delete rows!)
  for (const [no, ex] of existingByNo.entries()) {
    if (!touchedNos.has(no) && ex.paidPaise <= 0) {
      await tx
        .update(feeInstallment)
        .set({ amount: "0.00", status: "waived", ...(refill && !chargeNos.has(no) ? { paidAmount: "0.00" } : {}) })
        .where(eq(feeInstallment.installmentId, ex.installmentId));
    }
  }

  await syncInvoiceFinancialsTx(params.invoiceId, tx, asOfDateIso);
}

// ---- Fee Plan Assignment & Regeneration (Hooks for C5 & C11 UI) -------------

export async function assignOrUpdateStudentFeePlan(
  params: {
    enrollmentId: number;
    structureId: number;
    paymentPlanId: number;
    chosenOn?: string | null;
    reason?: string | null;
    actorUserId?: number | null;
    /** Last dates chosen by hand, one per instalment. */
    dueDates?: readonly string[] | null;
  },
  externalTx?: Tx,
): Promise<{
  invoiceId: number;
  invoiceNo: string;
  planId: number;
  installmentCount: number;
  netPayable: number;
}> {
  const run = async (tx: Tx) => {
    const today = todayCollegeIso();
    const chosenOn = params.chosenOn?.trim() || today;

    const enRows = await tx
      .select({
        enrollmentId: enrollment.enrollmentId,
        studentId: enrollment.studentId,
        ayId: enrollment.ayId,
        ayLabel: academicYear.label,
        isHosteller: enrollment.isHosteller,
        yearNo: enrollment.yearNo,
        programmeId: batch.programmeId,
        ayStart: academicYear.startDate,
      })
      .from(enrollment)
      .innerJoin(academicYear, eq(enrollment.ayId, academicYear.ayId))
      .innerJoin(batch, eq(enrollment.batchId, batch.batchId))
      .where(eq(enrollment.enrollmentId, params.enrollmentId))
      .limit(1);
    if (enRows.length === 0) throw new Error("Enrollment not found.");
    const en = enRows[0];

    const existingPlanRows = await tx
      .select()
      .from(studentFeePlan)
      .where(eq(studentFeePlan.enrollmentId, params.enrollmentId))
      .limit(1);
    const oldPlan = existingPlanRows[0] ?? null;

    const calc = await calculateFeePlan(
      {
        structureId: params.structureId,
        isHosteller: en.isHosteller === 1,
        planId: params.paymentPlanId,
        startDate: chosenOn,
        // A student stays on the fee and the plan they have, also when new students get others.
        keeps: { structureId: oldPlan?.structureId, planId: oldPlan?.paymentPlanId },
      },
      tx,
    );
    if (calc.totalPaise <= 0) throw new Error("This fee has no amounts yet. Enter them in Fee Setup first.");

    if (oldPlan?.structureId !== params.structureId) {
      const [fee] = await tx.select().from(feeStructure).where(eq(feeStructure.structureId, params.structureId)).limit(1);
      if (!fee || fee.programmeId !== en.programmeId || fee.ayId !== en.ayId || fee.yearNo !== en.yearNo) {
        throw new Error("This fee is not for the student's course and year.");
      }
    }
    if (params.dueDates) {
      const problem = dueDatesProblem(params.dueDates, calc.installments.length, en.ayStart, isValidIsoDate);
      if (problem) throw new Error(problem);
    }

    if (existingPlanRows.length > 0) {
      await tx
        .update(studentFeePlan)
        .set({
          structureId: params.structureId,
          paymentPlanId: params.paymentPlanId,
          chosenOn,
        })
        .where(eq(studentFeePlan.id, existingPlanRows[0].id));
    } else {
      await tx.insert(studentFeePlan).values({
        enrollmentId: params.enrollmentId,
        structureId: params.structureId,
        paymentPlanId: params.paymentPlanId,
        chosenOn,
        createdBy: params.actorUserId ?? null,
      });
    }

    const existingInvoices = await tx
      .select()
      .from(invoice)
      .where(eq(invoice.enrollmentId, params.enrollmentId))
      .orderBy(asc(invoice.invoiceId));

    let targetInvoice = existingInvoices[0] ?? null;
    if (!targetInvoice) {
      const seq = await allocateSequentialBillingNumber(
        { kind: "invoice", ayId: en.ayId, ayLabel: en.ayLabel },
        tx,
      );
      const [insInv] = await tx.insert(invoice).values({
        enrollmentId: params.enrollmentId,
        structureId: params.structureId,
        ayId: en.ayId,
        invoiceNo: seq.formatted,
        issuedOn: today,
        dueDate: calc.installments[0]?.dueDate ?? today,
        totalAmount: "0.00",
        discountAmount: "0.00",
        fineAmount: "0.00",
        status: "unpaid",
        remarks: `Fee plan: ${calc.structureName} (${calc.planName})`,
        createdBy: params.actorUserId ?? null,
      });
      const newInvRows = await tx
        .select()
        .from(invoice)
        .where(eq(invoice.invoiceId, Number(insInv.insertId)))
        .limit(1);
      targetInvoice = newInvRows[0];
    } else {
      await tx
        .update(invoice)
        .set({
          structureId: params.structureId,
          ayId: en.ayId,
          remarks: `Fee plan: ${calc.structureName} (${calc.planName})`,
        })
        .where(eq(invoice.invoiceId, targetInvoice.invoiceId));
    }

    // Archive old structure lines (never delete!) and insert fresh lines for current hostel state
    await tx
      .update(invoiceLine)
      .set({ isActive: 0 })
      .where(
        and(
          eq(invoiceLine.invoiceId, targetInvoice.invoiceId),
          eq(invoiceLine.source, "structure"),
          eq(invoiceLine.isActive, 1),
        ),
      );

    for (const line of calc.lines) {
      await tx.insert(invoiceLine).values({
        invoiceId: targetInvoice.invoiceId,
        headId: line.headId,
        description: line.isOneTime ? `${line.headName} (One-time)` : line.headName,
        amount: line.amount.toFixed(2),
        source: "structure",
        referenceId: line.itemId,
        isActive: 1,
      });
    }

    await rebuildInvoiceScheduleFromSourcesTx(
      {
        invoiceId: targetInvoice.invoiceId,
        enrollmentId: params.enrollmentId,
        plan: { paymentPlanId: params.paymentPlanId, chosenOn },
        dueDates: params.dueDates,
        keepDates: oldPlan?.paymentPlanId === params.paymentPlanId && oldPlan.chosenOn === chosenOn,
        refill: oldPlan !== null,
        asOfDateIso: today,
      },
      tx,
    );

    const refreshed = await syncInvoiceFinancialsTx(targetInvoice.invoiceId, tx, today);

    await recordAudit(
      {
        userId: params.actorUserId ?? null,
        action:
          existingPlanRows.length > 0
            ? "fees.billing.plan_regenerate"
            : "fees.billing.plan_assign",
        entityName: "student_fee_plan",
        entityId: params.enrollmentId,
        oldValue:
          existingPlanRows.length > 0
            ? {
                structureId: existingPlanRows[0].structureId,
                paymentPlanId: existingPlanRows[0].paymentPlanId,
              }
            : null,
        newValue: {
          structureId: params.structureId,
          paymentPlanId: params.paymentPlanId,
          isHosteller: en.isHosteller === 1,
          netPayable: paiseToRupees(refreshed.netPayablePaise),
          reason: params.reason ?? null,
        },
      },
      tx,
    );

    return {
      invoiceId: targetInvoice.invoiceId,
      invoiceNo: targetInvoice.invoiceNo,
      planId: params.paymentPlanId,
      installmentCount: calc.installments.length,
      netPayable: paiseToRupees(refreshed.netPayablePaise),
    };
  };

  if (externalTx) return run(externalTx);
  return withTransaction(run);
}

/**
 * On admission, promotion or import: gives the student the fee of their course and year with
 * the plan new students get. Does nothing while no fee is set for that year.
 */
export async function tryAutoAssignDefaultFeePlanForEnrollment(
  params: {
    enrollmentId: number;
    paymentPlanId?: number | null;
    actorUserId?: number | null;
  },
  externalTx?: Tx,
): Promise<{ assigned: boolean; invoiceId?: number; invoiceNo?: string }> {
  const run = async (tx: Tx) => {
    const existing = await tx
      .select({ id: studentFeePlan.id })
      .from(studentFeePlan)
      .where(eq(studentFeePlan.enrollmentId, params.enrollmentId))
      .limit(1);
    if (existing.length > 0) return { assigned: false };

    const enRows = await tx
      .select({
        enrollmentId: enrollment.enrollmentId,
        ayId: enrollment.ayId,
        yearNo: enrollment.yearNo,
        programmeId: batch.programmeId,
      })
      .from(enrollment)
      .innerJoin(batch, eq(enrollment.batchId, batch.batchId))
      .where(eq(enrollment.enrollmentId, params.enrollmentId))
      .limit(1);
    if (enRows.length === 0) return { assigned: false };
    const en = enRows[0];

    const [fee, plan] = await Promise.all([
      findFee({ programmeId: en.programmeId, ayId: en.ayId, yearNo: en.yearNo }, tx),
      params.paymentPlanId ? { planId: params.paymentPlanId } : getDefaultPlan(tx),
    ]);
    if (!fee || !plan) return { assigned: false };

    const assigned = await assignOrUpdateStudentFeePlan(
      {
        enrollmentId: params.enrollmentId,
        structureId: fee.structureId,
        paymentPlanId: plan.planId,
        reason: "Auto-assigned on enrollment creation",
        actorUserId: params.actorUserId ?? null,
      },
      tx,
    );

    return {
      assigned: true,
      invoiceId: assigned.invoiceId,
      invoiceNo: assigned.invoiceNo,
    };
  };

  if (externalTx) return run(externalTx);
  return withTransaction(run);
}

/**
 * C5 Hook — Called whenever `enrollment.is_hosteller` changes.
 * Regenerates the enrollment's fee plan lines & unpaid installments automatically if a plan is assigned.
 */
export async function syncEnrollmentFeePlanAfterHostellerChange(
  params: {
    enrollmentId: number;
    actorUserId?: number | null;
    reason?: string;
  },
  externalTx?: Tx,
): Promise<{ updated: boolean; netPayable?: number }> {
  const run = async (tx: Tx) => {
    const planRows = await tx
      .select()
      .from(studentFeePlan)
      .where(eq(studentFeePlan.enrollmentId, params.enrollmentId))
      .limit(1);
    if (planRows.length === 0) return { updated: false };

    const res = await assignOrUpdateStudentFeePlan(
      {
        enrollmentId: params.enrollmentId,
        structureId: planRows[0].structureId,
        paymentPlanId: planRows[0].paymentPlanId,
        chosenOn: planRows[0].chosenOn,
        reason: params.reason ?? "Hosteller status changed on enrollment",
        actorUserId: params.actorUserId ?? null,
      },
      tx,
    );
    return { updated: true, netPayable: res.netPayable };
  };

  if (externalTx) return run(externalTx);
  return withTransaction(run);
}

// ---- Fees taken off again (concessions) -------------------------------------

export async function rebalanceExistingEnrollmentScheduleTx(
  enrollmentId: number,
  tx: Tx,
): Promise<void> {
  const [[plan], [inv]] = await Promise.all([
    tx.select().from(studentFeePlan).where(eq(studentFeePlan.enrollmentId, enrollmentId)).limit(1),
    tx
      .select({ invoiceId: invoice.invoiceId })
      .from(invoice)
      .where(eq(invoice.enrollmentId, enrollmentId))
      .orderBy(asc(invoice.invoiceId))
      .limit(1),
  ]);
  if (!inv) return;
  await rebuildInvoiceScheduleFromSourcesTx(
    {
      invoiceId: inv.invoiceId,
      enrollmentId,
      plan: plan ? { paymentPlanId: plan.paymentPlanId, chosenOn: plan.chosenOn } : null,
      keepDates: true,
    },
    tx,
  );
}

export type AddConcessionParams = {
  enrollmentId: number;
  headId?: number | null;
  amountRupees: number;
  reason: string;
  actorUserId: number;
};

/**
 * Grants a concession inside the caller's transaction. Used by the fee account
 * page and by add-on training to reverse a training fee on cancellation.
 */
export async function addStudentConcessionTx(
  params: AddConcessionParams,
  tx: Tx,
): Promise<{ concessionId: number; amount: number }> {
  {
    const paise = toPaise(params.amountRupees);
    if (paise <= 0) throw new Error("Concession amount must be greater than zero.");

    const invRows = await tx
      .select()
      .from(invoice)
      .where(eq(invoice.enrollmentId, params.enrollmentId))
      .orderBy(asc(invoice.invoiceId))
      .limit(1);
    if (invRows.length === 0) {
      throw new Error("Assign a student fee plan before granting a concession.");
    }
    const inv = invRows[0];

    const staffRow = await getStaffByUserId(params.actorUserId);
    const amtStr = paiseToRupees(paise).toFixed(2);

    const [ins] = await tx.insert(concession).values({
      enrollmentId: params.enrollmentId,
      headId: params.headId ?? null,
      amount: amtStr,
      reason: params.reason.trim(),
      approvedBy: staffRow?.staffId ?? null,
      approvedByUserId: params.actorUserId,
      isActive: 1,
      createdBy: params.actorUserId,
    });
    const concessionId = Number(ins.insertId);

    await tx.insert(invoiceLine).values({
      invoiceId: inv.invoiceId,
      headId: params.headId ?? null,
      description: `Fee concession: ${params.reason.trim()}`,
      amount: (-paiseToRupees(paise)).toFixed(2),
      source: "concession",
      referenceId: concessionId,
      isActive: 1,
    });

    await rebalanceExistingEnrollmentScheduleTx(params.enrollmentId, tx);

    await recordAudit(
      {
        userId: params.actorUserId,
        action: "fees.concession.create",
        entityName: "concession",
        entityId: concessionId,
        newValue: {
          enrollmentId: params.enrollmentId,
          headId: params.headId ?? null,
          amount: amtStr,
          reason: params.reason.trim(),
        },
      },
      tx,
    );

    return { concessionId, amount: paiseToRupees(paise) };
  }
}

// ---- Payment Collection (Counter & Online Gateway) + Receipts ---------------

export async function recordFeePayment(
  params: {
    invoiceId: number;
    amountRupees: number;
    modeCodeOrId: string | number;
    installmentId?: number | null;
    transactionRef?: string | null;
    paidOnIso?: string | null;
    actorUserId?: number | null;
    idempotencyKey?: string | null;
    waiveFine?: boolean;
    waiveFineReason?: string | null;
    notes?: string | null;
    gatewayStatus?: string | null;
    /** Of a cheque or demand draft. */
    bankName?: string | null;
    chequeDate?: string | null;
  },
  externalTx?: Tx,
): Promise<{
  paymentId: number;
  receiptId: number;
  receiptNo: string;
  amount: number;
  appliedFineAmount: number;
  /** The late fine taken off with this payment. */
  waivedFineAmount: number;
  duplicate: boolean;
  /** The instalments it went to, and what is left to pay after it. Empty and null for a repeat. */
  parts: PaymentPart[];
  balanceAfter: number | null;
  /** The receipt email queued, if any: send it with dispatchOutboxIds after the transaction commits. */
  outboxIds: number[];
}> {
  const run = async (tx: Tx) => {
    if (params.idempotencyKey) {
      const existingPay = await tx
        .select({
          paymentId: payment.paymentId,
          amount: payment.amount,
          receiptId: receipt.receiptId,
          receiptNo: receipt.receiptNo,
        })
        .from(payment)
        .innerJoin(receipt, eq(receipt.paymentId, payment.paymentId))
        .where(eq(payment.idempotencyKey, params.idempotencyKey))
        .limit(1);

      if (existingPay.length > 0) {
        return {
          paymentId: existingPay[0].paymentId,
          receiptId: existingPay[0].receiptId,
          receiptNo: existingPay[0].receiptNo,
          amount: Number(existingPay[0].amount),
          appliedFineAmount: 0,
          waivedFineAmount: 0,
          duplicate: true,
          parts: [] as PaymentPart[],
          balanceAfter: null as number | null,
          outboxIds: [] as number[],
        };
      }
    }

    const payPaise = toPaise(params.amountRupees);
    if (payPaise <= 0) throw new Error("Payment amount must be greater than zero.");
    const receiptOutboxIds: number[] = [];

    const today = todayCollegeIso();
    const paidDateOnly = params.paidOnIso?.slice(0, 10) || today;
    const paidTimestamp =
      params.paidOnIso && params.paidOnIso.length > 10
        ? params.paidOnIso
        : `${paidDateOnly} ${collegeTime()}`;

    // Lock invoice & fetch installments
    await tx.execute(
      sql`SELECT invoice_id FROM invoice WHERE invoice_id = ${params.invoiceId} FOR UPDATE`,
    );

    const invRows = await tx
      .select({
        invoiceId: invoice.invoiceId,
        enrollmentId: invoice.enrollmentId,
        ayId: invoice.ayId,
      })
      .from(invoice)
      .where(eq(invoice.invoiceId, params.invoiceId))
      .limit(1);

    if (invRows.length === 0) throw new Error("Invoice not found.");
    const inv = invRows[0];

    const enRows = await tx
      .select({
        enrollmentId: enrollment.enrollmentId,
        studentId: enrollment.studentId,
        studentName: student.name,
        studentEmail: student.email,
        ayId: enrollment.ayId,
        ayLabel: academicYear.label,
      })
      .from(enrollment)
      .innerJoin(student, eq(enrollment.studentId, student.studentId))
      .innerJoin(academicYear, eq(enrollment.ayId, academicYear.ayId))
      .where(eq(enrollment.enrollmentId, inv.enrollmentId))
      .limit(1);
    const en = enRows[0];
    const resolvedAyId = inv.ayId ?? en.ayId;
    const resolvedAyLabel = en.ayLabel;

    // Resolve payment mode master value
    const paymentModes = await getMaster("payment_mode");
    const matchedMode =
      paymentModes.find(
        (m) =>
          String(m.valueId) === String(params.modeCodeOrId) ||
          m.code.toLowerCase() === String(params.modeCodeOrId).toLowerCase(),
      ) ?? null;
    const modeCode = matchedMode?.code ?? String(params.modeCodeOrId).toLowerCase();
    const modeLabel = paymentModeLabel(modeCode, matchedMode?.label ?? null);
    const modeId = matchedMode?.valueId ?? null;

    // Whoever closed their day takes no more money on it (online and internal transfers exempt).
    if (params.gatewayStatus !== "paid_online" && modeCode !== CREDIT_TRANSFER_MODE) {
      await assertCounterDayOpenTx(params.actorUserId, tx);
    }

    // Post any late fine not yet billed (the daily job usually has), then optionally waive it.
    const accrual = await accrueLateFinesTx(params.invoiceId, paidDateOnly, tx);
    const appliedFinePaise = accrual.addedPaise;
    let waivedPaise = 0;
    if (params.waiveFine) {
      const allowWaive = await getSetting<boolean>("fees.allow_late_fine_waiver", true);
      if (!allowWaive) {
        throw new Error("Late fine waivers are disabled in system settings.");
      }
      if (!params.waiveFineReason || params.waiveFineReason.trim().length < 3) {
        throw new Error("Provide a reason (>= 3 characters) when waiving late fine.");
      }
      ({ waivedPaise } = await waiveOutstandingLateFinesTx(
        {
          invoiceId: params.invoiceId,
          reason: params.waiveFineReason.trim(),
          actorUserId: params.actorUserId ?? null,
          asOfDateIso: paidDateOnly,
        },
        tx,
      ));
    }
    // Read installments after the fine and any waiver changed their amounts.
    const instRows = await tx
      .select()
      .from(feeInstallment)
      .where(eq(feeInstallment.invoiceId, params.invoiceId))
      .orderBy(asc(feeInstallment.installmentNo));

    // Recompute totals & allocate oldest unpaid installment first
    const summaryBeforePay = await syncInvoiceFinancialsTx(params.invoiceId, tx, paidDateOnly);
    const maxAcceptablePaise = Math.max(
      0,
      summaryBeforePay.netPayablePaise - summaryBeforePay.totalPaidPaise,
    );
    if (payPaise > maxAcceptablePaise) {
      throw new Error(
        maxAcceptablePaise > 0
          ? `${rupees(paiseToRupees(payPaise))} is more than what is left to pay (${rupees(paiseToRupees(maxAcceptablePaise))}).`
          : "Nothing is left to pay for this year.",
      );
    }

    const allocation = allocatePaymentOldestFirst({
      installments: instRows.map((i) => ({
        installmentId: i.installmentId,
        installmentNo: i.installmentNo,
        dueDate: i.dueDate,
        amountPaise: toPaise(i.amount),
        paidPaise: toPaise(i.paidAmount),
        status: i.status as InstallmentStatus,
      })),
      paymentPaise: payPaise,
      asOfDateIso: paidDateOnly,
      preferredInstallmentId: params.installmentId ?? null,
    });

    for (const part of allocation.allocations) {
      await tx
        .update(feeInstallment)
        .set({
          paidAmount: paiseToRupees(part.newPaidPaise).toFixed(2),
          status: part.newStatus,
        })
        .where(eq(feeInstallment.installmentId, part.installmentId));
    }

    const collectorStaff = params.actorUserId
      ? await getStaffByUserId(params.actorUserId)
      : null;

    const [insPay] = await tx.insert(payment).values({
      invoiceId: params.invoiceId,
      installmentId: allocation.allocations[0]?.installmentId ?? params.installmentId ?? null,
      amount: paiseToRupees(payPaise).toFixed(2),
      mode: modeCode,
      modeId,
      transactionRef: params.transactionRef?.trim() || null,
      paidOn: paidTimestamp,
      receivedBy: collectorStaff?.staffId ?? null,
      receivedByUserId: params.actorUserId ?? null,
      gatewayStatus: params.gatewayStatus ?? "counter",
      idempotencyKey: params.idempotencyKey ?? null,
      isReversal: 0,
      reversedPaymentId: null,
      notes: params.notes?.trim() || null,
    });
    const paymentId = Number(insPay.insertId);

    const receiptSeq = await allocateSequentialBillingNumber(
      { kind: "receipt", ayId: resolvedAyId, ayLabel: resolvedAyLabel },
      tx,
    );

    const [insRcp] = await tx.insert(receipt).values({
      paymentId,
      receiptNo: receiptSeq.formatted,
      ayId: resolvedAyId,
      issuedOn: paidDateOnly,
      printTemplateId: null,
      reprintCount: 0,
      createdBy: params.actorUserId ?? null,
    });
    const receiptId = Number(insRcp.insertId);

    const afterSummary = await syncInvoiceFinancialsTx(params.invoiceId, tx, paidDateOnly);
    const balanceDueRupees = paiseToRupees(
      Math.max(0, afterSummary.netPayablePaise - afterSummary.totalPaidPaise),
    );

    const charges = await listChargesTx(params.invoiceId, tx);
    const parts: PaymentPart[] = allocation.allocations.map((x) => {
      const row = instRows.find((i) => i.installmentId === x.installmentId)!;
      const charge = charges.get(x.installmentId);
      return {
        ...(charge ? { name: charge.description } : {}),
        no: x.installmentNo,
        due: row.dueDate,
        amount: paiseToRupees(x.appliedPaise),
        left: paiseToRupees(Math.max(0, toPaise(row.amount) - x.newPaidPaise)),
      };
    });
    await savePaymentHeads(tx, {
      paymentId,
      invoiceId: params.invoiceId,
      amountPaise: payPaise,
      charges: instRows.flatMap((i) => {
        const charge = charges.get(i.installmentId);
        if (!charge?.active) return [];
        const now = allocation.allocations.find((a) => a.installmentId === i.installmentId);
        const paidPaise = now?.appliedPaise ?? 0;
        return [{ bucket: charge.bucket, paidPaise, leftPaise: Math.max(0, toPaise(i.amount) - (now?.newPaidPaise ?? toPaise(i.paidAmount))) }];
      }),
    });
    try {
      await tx.insert(paymentDetail).values({
        paymentId,
        parts,
        balanceAfter: balanceDueRupees.toFixed(2),
        bankName: params.bankName ?? null,
        chequeDate: params.chequeDate ?? null,
      });
    } catch (e) {
      if (!isMissingTable(e)) throw e;
      if (params.bankName) throw new Error("Cheques and drafts can be taken after database change 69 is run.");
    }

    await recordAudit(
      {
        userId: params.actorUserId ?? null,
        action: "fees.payment.create",
        entityName: "payment",
        entityId: paymentId,
        newValue: {
          invoiceId: params.invoiceId,
          receiptId,
          receiptNo: receiptSeq.formatted,
          amount: paiseToRupees(payPaise),
          mode: modeCode,
          appliedFine: paiseToRupees(appliedFinePaise),
          allocations: allocation.allocations.map((a) => ({
            installmentNo: a.installmentNo,
            applied: paiseToRupees(a.appliedPaise),
          })),
        },
      },
      tx,
    );

    if (en.studentEmail) {
      const tplExists = await tx
        .select({ templateId: messageTemplate.templateId })
        .from(messageTemplate)
        .where(and(eq(messageTemplate.code, "fee_receipt_issued"), eq(messageTemplate.isActive, 1)))
        .limit(1);

      if (tplExists.length > 0) {
        const [instRow] = await tx
          .select({ name: institution.name })
          .from(institution)
          .limit(1);
        receiptOutboxIds.push(await queueMessage(
          {
            channel: "email",
            toAddress: en.studentEmail,
            templateCode: "fee_receipt_issued",
            variables: {
              institution_name: instRow?.name ?? "Nursing College",
              student_name: en.studentName,
              receipt_no: receiptSeq.formatted,
              issued_on: paidDateOnly,
              amount_paid: `₹ ${paiseToRupees(payPaise).toLocaleString("en-IN", { minimumFractionDigits: 2 })}`,
              amount_words: amountToIndianWords(paiseToRupees(payPaise)),
              payment_mode: modeLabel,
              balance_due: `₹ ${balanceDueRupees.toLocaleString("en-IN", { minimumFractionDigits: 2 })}`,
              action_url: `/fees/receipts/${receiptId}`,
            },
            relatedEntity: "receipt",
            relatedId: receiptId,
          },
          tx,
        ));
      }
    }

    return {
      paymentId,
      receiptId,
      receiptNo: receiptSeq.formatted,
      amount: paiseToRupees(payPaise),
      appliedFineAmount: paiseToRupees(appliedFinePaise),
      waivedFineAmount: paiseToRupees(waivedPaise),
      duplicate: false,
      parts,
      balanceAfter: balanceDueRupees as number | null,
      outboxIds: receiptOutboxIds,
    };
  };

  if (externalTx) return run(externalTx);
  return withTransaction(run);
}

/**
 * What `recordFeePayment` would do with this payment: it is saved and taken back again,
 * so every rule is the real one and no receipt number is used up.
 */
export async function previewFeePayment(
  params: Parameters<typeof recordFeePayment>[0],
): Promise<{ parts: PaymentPart[]; balanceAfter: number }> {
  const stop = new Error("preview");
  let seen: Awaited<ReturnType<typeof recordFeePayment>> | null = null;
  try {
    await withTransaction(async (tx) => {
      seen = await recordFeePayment({ ...params, idempotencyKey: null }, tx);
      throw stop;
    });
  } catch (e) {
    if (e !== stop) throw e;
  }
  const { parts, balanceAfter } = seen!;
  return { parts, balanceAfter: balanceAfter ?? 0 };
}

// ---- Receipts: prints, and what stands on one ---------------------------------

/** The day at the college when a payment was typed, whatever the clock of the database. */
export const enteredOnSql = () =>
  sql<string>`DATE_FORMAT(COALESCE(CONVERT_TZ(${payment.createdAt}, @@session.time_zone, '+05:30'), ${payment.createdAt}), '%Y-%m-%d')`;

/** Counts a print at the office. 0: the original; 1, 2…: a duplicate. */
export async function recordReceiptPrint(params: { receiptId: number; actorUserId: number | null }): Promise<{ copy: number }> {
  return withTransaction(async (tx) => {
    const [r] = await tx
      .select({ receiptNo: receipt.receiptNo, copies: receipt.reprintCount, printedAt: receipt.lastReprintedAt })
      .from(receipt)
      .where(eq(receipt.receiptId, params.receiptId))
      .limit(1)
      .for("update");
    if (!r) throw new Error("Receipt not found.");
    const copy = r.copies > 0 || r.printedAt !== null ? r.copies + 1 : 0;
    await tx
      .update(receipt)
      .set({ reprintCount: copy, lastReprintedAt: new Date().toISOString().slice(0, 19).replace("T", " ") })
      .where(eq(receipt.receiptId, params.receiptId));
    await recordAudit(
      {
        userId: params.actorUserId,
        action: copy === 0 ? "fees.receipt.print" : "fees.receipt.reprint",
        entityName: "receipt",
        entityId: params.receiptId,
        newValue: { receiptNo: r.receiptNo, duplicate: copy },
      },
      tx,
    );
    return { copy };
  });
}

export async function getReceiptPrintData(
  receiptId: number,
): Promise<ReceiptPrintDTO | null> {
  const rows = await db
    .select({
      receiptId: receipt.receiptId,
      receiptNo: receipt.receiptNo,
      issuedOn: receipt.issuedOn,
      reprintCount: receipt.reprintCount,
      lastReprintedAt: receipt.lastReprintedAt,
      paymentId: payment.paymentId,
      amount: payment.amount,
      mode: payment.mode,
      modeLabel: masterValue.label,
      transactionRef: payment.transactionRef,
      paidOn: payment.paidOn,
      gatewayStatus: payment.gatewayStatus,
      enteredOn: enteredOnSql(),
      receivedByUserId: payment.receivedByUserId,
      staffName: staff.name,
      userName: userAccount.username,
      invoiceId: invoice.invoiceId,
      invoiceNo: invoice.invoiceNo,
      totalAmount: invoice.totalAmount,
      discountAmount: invoice.discountAmount,
      fineAmount: invoice.fineAmount,
      enrollmentId: enrollment.enrollmentId,
      rollNo: rollNoShown,
      yearNo: enrollment.yearNo,
      isHosteller: enrollment.isHosteller,
      ayLabel: academicYear.label,
      batchName: batch.name,
      programmeName: programme.name,
      studentId: student.studentId,
      studentName: student.name,
      admissionNo: student.admissionNo,
    })
    .from(receipt)
    .innerJoin(payment, eq(receipt.paymentId, payment.paymentId))
    .innerJoin(invoice, eq(payment.invoiceId, invoice.invoiceId))
    .innerJoin(enrollment, eq(invoice.enrollmentId, enrollment.enrollmentId))
    .innerJoin(student, eq(enrollment.studentId, student.studentId))
    .innerJoin(academicYear, eq(enrollment.ayId, academicYear.ayId))
    .innerJoin(batch, eq(enrollment.batchId, batch.batchId))
    .innerJoin(programme, eq(batch.programmeId, programme.programmeId))
    .leftJoin(masterValue, eq(payment.modeId, masterValue.valueId))
    .leftJoin(staff, eq(payment.receivedBy, staff.staffId))
    .leftJoin(userAccount, eq(payment.receivedByUserId, userAccount.userId))
    .where(eq(receipt.receiptId, receiptId))
    .limit(1);

  if (rows.length === 0) return null;
  const r = rows[0];

  const [instInfoRows, [detail], allPayRows, backRows, [cancel]] = await Promise.all([
    db.select().from(institution).limit(1),
    db
      .select()
      .from(paymentDetail)
      .where(eq(paymentDetail.paymentId, r.paymentId))
      .catch((e) => {
        if (isMissingTable(e)) return [];
        throw e;
      }),
    db
      .select({ amount: payment.amount })
      .from(payment)
      // Up to this one: what came later has nothing to do with this receipt.
      .where(and(eq(payment.invoiceId, r.invoiceId), lte(payment.paymentId, r.paymentId))),
    db
      .select({ amount: payment.amount, paidOn: payment.paidOn, gatewayStatus: payment.gatewayStatus })
      .from(payment)
      .where(eq(payment.reversedPaymentId, r.paymentId))
      .orderBy(asc(payment.paymentId)),
    db
      .select({ on: receiptCancel.happenedOn, reason: receiptCancel.reason, by: sql<string>`COALESCE(${staff.name}, ${userAccount.username})` })
      .from(receiptCancel)
      .innerJoin(userAccount, eq(receiptCancel.cancelledBy, userAccount.userId))
      .leftJoin(staff, eq(staff.userId, userAccount.userId))
      .where(eq(receiptCancel.paymentId, r.paymentId))
      .limit(1)
      .catch((e) => {
        if (isMissingTable(e)) return [];
        throw e;
      }),
  ]);
  const voiding = backRows.find((x) => isVoidKind(x.gatewayStatus));
  const refunded = backRows.filter((x) => !isVoidKind(x.gatewayStatus));

  const inst = instInfoRows[0];
  const paidAmt = Number(r.amount);
  const netTotalPaise = Math.max(
    0,
    toPaise(r.totalAmount) - toPaise(r.discountAmount) + toPaise(r.fineAmount),
  );
  let totalPaidPaise = 0;
  for (const p of allPayRows) totalPaidPaise += Math.round(Number(p.amount) * 100);
  totalPaidPaise = Math.max(0, totalPaidPaise);
  const balanceDuePaise = Math.max(0, netTotalPaise - totalPaidPaise);

  return {
    receiptId: r.receiptId,
    receiptNo: r.receiptNo,
    issuedOn: r.issuedOn,
    reprintCount: r.reprintCount,
    lastReprintedAt: r.lastReprintedAt,
    paymentId: r.paymentId,
    amount: paidAmt,
    amountInWords: amountToIndianWords(paidAmt),
    modeCode: r.mode ?? "cash",
    modeLabel: paymentModeLabel(r.mode, r.modeLabel),
    transactionRef: r.transactionRef,
    paidOn: r.paidOn,
    receivedByName:
      r.gatewayStatus === "online" || r.gatewayStatus === "paid_online"
        ? "Online Payment Gateway"
        : (r.staffName ?? r.userName ?? "Accounts Desk"),
    gatewayStatus: r.gatewayStatus,
    institution: {
      name: inst?.name ?? "Nursing College",
      address: inst?.address ?? null,
      phone: inst?.phone ?? null,
      email: inst?.email ?? null,
      councilCode: inst?.councilRegNo ?? null,
      logoUrl: inst?.logoUrl ?? null,
      website: inst?.website ?? null,
      universityAffiliation: inst?.universityAffiliation ?? null,
    },
    student: {
      studentId: r.studentId,
      enrollmentId: r.enrollmentId,
      name: r.studentName,
      admissionNo: r.admissionNo,
      rollNo: r.rollNo,
      programmeName: r.programmeName,
      batchName: r.batchName,
      yearNo: r.yearNo,
      ayLabel: r.ayLabel,
      isHosteller: r.isHosteller === 1,
    },
    invoice: {
      invoiceId: r.invoiceId,
      invoiceNo: r.invoiceNo,
    },
    parts: (detail?.parts as PaymentPart[] | undefined) ?? null,
    balanceAfter: detail?.balanceAfter != null ? Number(detail.balanceAfter) : paiseToRupees(balanceDuePaise),
    bankName: detail?.bankName ?? null,
    chequeDate: detail?.chequeDate ?? null,
    enteredOn: r.enteredOn,
    receivedByUserId: r.receivedByUserId,
    voided: voiding
      ? { kind: voiding.gatewayStatus as VoidKind, on: cancel?.on ?? voiding.paidOn.slice(0, 10), reason: cancel?.reason ?? null, by: cancel?.by ?? null }
      : null,
    givenBack: refunded.length
      ? { amount: refunded.reduce((n, x) => n - Math.round(Number(x.amount) * 100), 0) / 100, on: refunded.at(-1)!.paidOn.slice(0, 10) }
      : null,
  };
}

// ---- Online Gateway Flow ----------------------------------------------------

export async function createOnlinePaymentOrder(params: {
  enrollmentId: number;
  amountRupees?: number;
  actorUserId: number;
  originUrl?: string;
}): Promise<{
  orderId: number;
  gatewayOrderRef: string;
  gatewayName: string;
  amountRupees: number;
  checkoutUrl: string;
  idempotencyKey: string;
}> {
  if (!isOnlinePaymentOn()) throw new Error(ONLINE_PAYMENT_OFF);
  const account = await getStudentFeeAccount(params.enrollmentId);
  if (!account || !account.invoice) {
    throw new Error("No fee invoice found for this enrollment.");
  }
  const maxPayable = Number(
    (account.dues.totalDue + account.applicableLateFine.totalFine).toFixed(2),
  );
  const payable =
    params.amountRupees != null && params.amountRupees > 0
      ? Math.min(params.amountRupees, maxPayable)
      : maxPayable;
  if (payable <= 0) {
    throw new Error("No pending fee dues remain on this enrollment.");
  }

  const enRows = await db
    .select({
      studentName: student.name,
      studentEmail: student.email,
      studentPhone: student.phone,
    })
    .from(enrollment)
    .innerJoin(student, eq(enrollment.studentId, student.studentId))
    .where(eq(enrollment.enrollmentId, params.enrollmentId))
    .limit(1);
  if (enRows.length === 0) throw new Error("Enrollment not found.");

  const gateway = getPaymentGateway();
  const idempotencyKey = `gw_${account.invoice.invoiceId}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const callbackUrl = `${params.originUrl ?? ""}/fees/pay/callback`;

  const orderOut = await gateway.createOrder({
    enrollmentId: params.enrollmentId,
    invoiceId: account.invoice.invoiceId,
    invoiceNo: account.invoice.invoiceNo,
    amountRupees: payable,
    studentName: enRows[0].studentName,
    studentEmail: enRows[0].studentEmail,
    studentPhone: enRows[0].studentPhone,
    idempotencyKey,
    callbackUrl,
  });

  const [ins] = await db.insert(paymentGatewayOrder).values({
    gatewayOrderRef: orderOut.gatewayOrderRef,
    enrollmentId: params.enrollmentId,
    invoiceId: account.invoice.invoiceId,
    gatewayName: orderOut.gatewayName,
    amount: orderOut.amountRupees.toFixed(2),
    currency: orderOut.currency,
    idempotencyKey,
    status: "created",
    metadata: orderOut.metadata,
    createdBy: params.actorUserId,
  });

  return {
    orderId: Number(ins.insertId),
    gatewayOrderRef: orderOut.gatewayOrderRef,
    gatewayName: orderOut.gatewayName,
    amountRupees: orderOut.amountRupees,
    checkoutUrl: orderOut.checkoutUrl,
    idempotencyKey,
  };
}

export async function finalizeOnlineGatewayOrder(params: {
  gatewayOrderRef: string;
  gatewayPaymentRef: string;
  signature: string;
  modeCode?: string;
  actorUserId?: number | null;
}): Promise<{
  verified: boolean;
  paymentId?: number;
  receiptId?: number;
  receiptNo?: string;
  duplicate?: boolean;
  error?: string;
}> {
  const orderRows = await db
    .select()
    .from(paymentGatewayOrder)
    .where(eq(paymentGatewayOrder.gatewayOrderRef, params.gatewayOrderRef))
    .limit(1);
  if (orderRows.length === 0) {
    return { verified: false, error: "Gateway order not found." };
  }
  const order = orderRows[0];

  if (order.status === "paid" && order.paymentId) {
    const existingRcp = await db
      .select({ receiptId: receipt.receiptId, receiptNo: receipt.receiptNo })
      .from(receipt)
      .where(eq(receipt.paymentId, order.paymentId))
      .limit(1);
    return {
      verified: true,
      paymentId: order.paymentId,
      receiptId: existingRcp[0]?.receiptId,
      receiptNo: existingRcp[0]?.receiptNo,
      duplicate: true,
    };
  }

  // Without a payment company nothing was paid, so no receipt may come out of this.
  if (!isOnlinePaymentOn()) return { verified: false, error: ONLINE_PAYMENT_OFF };

  const gateway = getPaymentGateway();
  const verification = await gateway.verifyCallback({
    gatewayOrderRef: order.gatewayOrderRef,
    gatewayPaymentRef: params.gatewayPaymentRef,
    signature: params.signature,
    amountRupees: Number(order.amount),
  });

  if (!verification.verified || verification.status !== "paid") {
    await db
      .update(paymentGatewayOrder)
      .set({ status: "failed" })
      .where(eq(paymentGatewayOrder.orderId, order.orderId));
    return {
      verified: false,
      error: verification.failureReason ?? "Gateway verification failed.",
    };
  }

  const payRes = await withTransaction(async (tx) => {
    const rec = await recordFeePayment(
      {
        invoiceId: order.invoiceId,
        amountRupees: Number(order.amount),
        modeCodeOrId: params.modeCode ?? "upi",
        transactionRef: params.gatewayPaymentRef,
        actorUserId: params.actorUserId ?? order.createdBy,
        idempotencyKey: order.idempotencyKey,
        gatewayStatus: "paid_online",
        notes: `Online payment (${order.gatewayName}) Ref: ${params.gatewayPaymentRef}`,
      },
      tx,
    );

    await tx
      .update(paymentGatewayOrder)
      .set({ status: "paid", paymentId: rec.paymentId })
      .where(eq(paymentGatewayOrder.orderId, order.orderId));

    return rec;
  });
  await dispatchOutboxIds(payRes.outboxIds);

  return {
    verified: true,
    paymentId: payRes.paymentId,
    receiptId: payRes.receiptId,
    receiptNo: payRes.receiptNo,
    duplicate: payRes.duplicate,
  };
}

// ---- Exported Cross-Chunk Services (C12, C13, C15, Library, Hostel) --------

export async function getDues(enrollmentId: number): Promise<EnrollmentDuesResult> {
  return (await getDuesOf([enrollmentId])).get(enrollmentId)!;
}

function groupBy<T>(rows: readonly T[], key: (row: T) => number): Map<number, T[]> {
  const out = new Map<number, T[]>();
  for (const r of rows) {
    const list = out.get(key(r));
    if (list) list.push(r);
    else out.set(key(r), [r]);
  }
  return out;
}

/** What each of these enrollments was billed, paid and still owes, in four queries for all of them. */
export async function getDuesOf(enrollmentIds: readonly number[]): Promise<Map<number, EnrollmentDuesResult>> {
  const ids = [...new Set(enrollmentIds)];
  if (ids.length === 0) return new Map();
  const today = todayCollegeIso();
  const [planRows, invRows] = await Promise.all([
    db
      .select({ enrollmentId: studentFeePlan.enrollmentId })
      .from(studentFeePlan)
      .where(inArray(studentFeePlan.enrollmentId, ids)),
    db
      .select()
      .from(invoice)
      .where(inArray(invoice.enrollmentId, ids))
      .orderBy(asc(invoice.invoiceId)),
  ]);
  const invIds = invRows.map((i) => i.invoiceId);
  const [payRows, instRows] =
    invIds.length > 0
      ? await Promise.all([
          db
            .select({ invoiceId: payment.invoiceId, amount: payment.amount })
            .from(payment)
            .where(inArray(payment.invoiceId, invIds)),
          db
            .select()
            .from(feeInstallment)
            .where(inArray(feeInstallment.invoiceId, invIds))
            .orderBy(asc(feeInstallment.dueDate), asc(feeInstallment.installmentNo)),
        ])
      : [[], []];

  const planned = new Set(planRows.map((p) => p.enrollmentId));
  const invoices = groupBy(invRows, (x) => x.enrollmentId);
  const payments = groupBy(payRows, (x) => x.invoiceId);
  const installments = groupBy(instRows, (x) => x.invoiceId);
  return new Map(
    ids.map((id) => {
      const own = invoices.get(id) ?? [];
      return [
        id,
        duesOf(
          id,
          planned.has(id),
          own,
          own.flatMap((x) => payments.get(x.invoiceId) ?? []),
          // Several bills: their instalments again in the order they fall due.
          own
            .flatMap((x) => installments.get(x.invoiceId) ?? [])
            .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.installmentNo - b.installmentNo),
          today,
        ),
      ];
    }),
  );
}

function duesOf(
  enrollmentId: number,
  hasFeePlan: boolean,
  invRows: Array<typeof invoice.$inferSelect>,
  payRows: Array<{ amount: string }>,
  instRows: Array<typeof feeInstallment.$inferSelect>,
  today: string,
): EnrollmentDuesResult {
  if (invRows.length === 0) {
    return {
      enrollmentId,
      hasFeePlan,
      invoiceId: null,
      invoiceNo: null,
      totalAmount: 0,
      discountAmount: 0,
      fineAmount: 0,
      netTotal: 0,
      totalPaid: 0,
      totalDue: 0,
      creditBalance: 0,
      overdue: 0,
      nextDue: null,
      status: "unbilled",
      currency: "INR",
    };
  }

  let totalAmountPaise = 0;
  let discountAmountPaise = 0;
  let fineAmountPaise = 0;
  for (const inv of invRows) {
    totalAmountPaise += toPaise(inv.totalAmount);
    discountAmountPaise += toPaise(inv.discountAmount);
    fineAmountPaise += toPaise(inv.fineAmount);
  }

  let totalPaidPaise = 0;
  for (const p of payRows) {
    totalPaidPaise += Math.round(Number(p.amount) * 100);
  }
  totalPaidPaise = Math.max(0, totalPaidPaise);

  const netTotalPaise = Math.max(
    0,
    totalAmountPaise - discountAmountPaise + fineAmountPaise,
  );
  const totalDuePaise = Math.max(0, netTotalPaise - totalPaidPaise);

  let overduePaise = 0;
  let nextDue: EnrollmentDuesResult["nextDue"] = null;
  for (const inst of instRows) {
    const amtP = toPaise(inst.amount);
    const paidP = toPaise(inst.paidAmount);
    const dueP = Math.max(0, amtP - paidP);
    if (dueP <= 0 || inst.status === "waived") continue;

    if (inst.dueDate < today) {
      overduePaise += dueP;
    }
    if (!nextDue) {
      nextDue = {
        installmentId: inst.installmentId,
        installmentNo: inst.installmentNo,
        dueDate: inst.dueDate,
        amount: paiseToRupees(amtP),
        paidAmount: paiseToRupees(paidP),
        amountDue: paiseToRupees(dueP),
        status: inst.dueDate < today ? "overdue" : (inst.status as InstallmentStatus),
      };
    }
  }

  // Fallback if an ad-hoc invoice has due date in the past without installments
  if (instRows.length === 0 && totalDuePaise > 0) {
    const overdueInvDue = invRows[0].dueDate && invRows[0].dueDate < today;
    if (overdueInvDue) overduePaise = totalDuePaise;
  }

  const primaryInv = invRows[0];
  return {
    enrollmentId,
    hasFeePlan,
    invoiceId: primaryInv.invoiceId,
    invoiceNo: primaryInv.invoiceNo,
    totalAmount: paiseToRupees(totalAmountPaise),
    discountAmount: paiseToRupees(discountAmountPaise),
    fineAmount: paiseToRupees(fineAmountPaise),
    netTotal: paiseToRupees(netTotalPaise),
    totalPaid: paiseToRupees(totalPaidPaise),
    totalDue: paiseToRupees(totalDuePaise),
    creditBalance: paiseToRupees(creditBalancePaise(netTotalPaise, totalPaidPaise)),
    overdue: paiseToRupees(Math.min(overduePaise, totalDuePaise)),
    nextDue,
    status: primaryInv.status,
    currency: "INR",
  };
}

export async function hasClearedDues(enrollmentId: number): Promise<boolean> {
  const dues = await getDues(enrollmentId);
  return dues.totalDue <= 0;
}

/**
 * Shared service used by hostel, exams, re-evaluation, and library fines to post an
 * extra charge directly onto the student's active enrollment invoice.
 */
export async function createInvoiceLine(
  params: {
    enrollmentId: number;
    headId?: number | null;
    description: string;
    amount: number;
    source?: "extra_charge" | "late_fine" | "adjustment";
    referenceId?: number | null;
    dueDate?: string | null;
    actorUserId?: number | null;
  },
  externalTx?: Tx,
): Promise<{
  lineId: number;
  invoiceId: number;
  invoiceNo: string;
  newTotalDue: number;
}> {
  const run = async (tx: Tx) => {
    const amtPaise = toPaise(params.amount);
    if (amtPaise <= 0) throw new Error("Charge amount must be greater than zero.");

    const today = todayCollegeIso();
    const dueIso = params.dueDate?.trim() || today;

    const enRows = await tx
      .select({
        enrollmentId: enrollment.enrollmentId,
        ayId: enrollment.ayId,
        ayLabel: academicYear.label,
      })
      .from(enrollment)
      .innerJoin(academicYear, eq(enrollment.ayId, academicYear.ayId))
      .where(eq(enrollment.enrollmentId, params.enrollmentId))
      .limit(1);
    if (enRows.length === 0) throw new Error("Enrollment not found.");
    const en = enRows[0];

    const existingInvoices = await tx
      .select()
      .from(invoice)
      .where(eq(invoice.enrollmentId, params.enrollmentId))
      .orderBy(asc(invoice.invoiceId))
      .limit(1);

    let invId: number;
    let invNo: string;
    if (existingInvoices.length > 0) {
      invId = existingInvoices[0].invoiceId;
      invNo = existingInvoices[0].invoiceNo;
    } else {
      const seq = await allocateSequentialBillingNumber(
        { kind: "invoice", ayId: en.ayId, ayLabel: en.ayLabel },
        tx,
      );
      const [insInv] = await tx.insert(invoice).values({
        enrollmentId: params.enrollmentId,
        structureId: null,
        ayId: en.ayId,
        invoiceNo: seq.formatted,
        issuedOn: today,
        dueDate: dueIso,
        totalAmount: "0.00",
        discountAmount: "0.00",
        fineAmount: "0.00",
        status: "unpaid",
        remarks: "Student ledger invoice",
        createdBy: params.actorUserId ?? null,
      });
      invId = Number(insInv.insertId);
      invNo = seq.formatted;
    }

    const amtStr = paiseToRupees(amtPaise).toFixed(2);
    const [insLine] = await tx.insert(invoiceLine).values({
      invoiceId: invId,
      headId: params.headId ?? null,
      description: params.description.trim(),
      amount: amtStr,
      source: params.source ?? "extra_charge",
      referenceId: params.referenceId ?? null,
      isActive: 1,
    });
    const lineId = Number(insLine.insertId);

    // Reflect charge into the installment schedule so counter collection allocates seamlessly
    const instRows = await tx
      .select()
      .from(feeInstallment)
      .where(eq(feeInstallment.invoiceId, invId))
      .orderBy(asc(feeInstallment.installmentNo));

    // With a last date of its own it is an instalment by itself; else it goes with the next open one.
    const openInst = params.dueDate
      ? undefined
      : [...instRows]
          .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.installmentNo - b.installmentNo)
          .find((i) => i.status !== "waived" && toPaise(i.amount) > toPaise(i.paidAmount));
    if (openInst) {
      const nextAmt = toPaise(openInst.amount) + amtPaise;
      const derivedStatus = deriveInstallmentStatus({
        amountPaise: nextAmt,
        paidPaise: toPaise(openInst.paidAmount),
        dueDate: openInst.dueDate,
        asOfDateIso: today,
      });
      await tx
        .update(feeInstallment)
        .set({
          amount: paiseToRupees(nextAmt).toFixed(2),
          status: derivedStatus,
        })
        .where(eq(feeInstallment.installmentId, openInst.installmentId));
    } else {
      const nextNo =
        instRows.length > 0
          ? Math.max(...instRows.map((i) => i.installmentNo)) + 1
          : 1;
      const [insInst] = await tx.insert(feeInstallment).values({
        enrollmentId: params.enrollmentId,
        invoiceId: invId,
        installmentNo: nextNo,
        dueDate: dueIso,
        amount: amtStr,
        paidAmount: "0.00",
        waivedFine: "0.00",
        status: dueIso < today ? "overdue" : "due",
      });
      try {
        await tx.insert(feeCharge).values({ lineId, installmentId: Number(insInst.insertId) });
      } catch (e) {
        if (!isMissingTable(e)) throw e;
        if (params.dueDate) throw new Error("Extra charges can be added after database change 72 is run.");
      }
    }

    const summary = await syncInvoiceFinancialsTx(invId, tx, today);

    await recordAudit(
      {
        userId: params.actorUserId ?? null,
        action: "fees.invoice_line.create",
        entityName: "invoice_line",
        entityId: lineId,
        newValue: {
          enrollmentId: params.enrollmentId,
          invoiceId: invId,
          headId: params.headId ?? null,
          description: params.description.trim(),
          amount: amtStr,
          source: params.source ?? "extra_charge",
        },
      },
      tx,
    );

    return {
      lineId,
      invoiceId: invId,
      invoiceNo: invNo,
      newTotalDue: paiseToRupees(
        Math.max(0, summary.netPayablePaise - summary.totalPaidPaise),
      ),
    };
  };

  if (externalTx) return run(externalTx);
  return withTransaction(run);
}

/**
 * Takes a disciplinary fine or a library amount off the bill, also when it was paid: the
 * money then pays what is still open on this bill, the oldest first. Returns what is left
 * over (paise). `paidPaise` is known only for a charge with an instalment of its own; one
 * that went into another instalment gives what is left over.
 */
export async function takeFineOffTx(params: { lineId: number; reason: string; actorUserId: number }, tx: Tx): Promise<{ enrollmentId: number; paidPaise: number; overPaise: number }> {
  const [line] = await tx
    .select({ lineId: invoiceLine.lineId, invoiceId: invoiceLine.invoiceId, enrollmentId: invoice.enrollmentId, description: invoiceLine.description, amount: invoiceLine.amount, isActive: invoiceLine.isActive })
    .from(invoiceLine)
    .innerJoin(invoice, eq(invoiceLine.invoiceId, invoice.invoiceId))
    .where(eq(invoiceLine.lineId, params.lineId))
    .limit(1);
  if (!line) throw new Error("The fine was not found on the bill.");
  await tx.execute(sql`SELECT invoice_id FROM invoice WHERE invoice_id = ${line.invoiceId} FOR UPDATE`);
  if (line.isActive !== 1) return { enrollmentId: line.enrollmentId, paidPaise: 0, overPaise: 0 };

  const own = [...(await listChargesTx(line.invoiceId, tx))].find(([, c]) => c.lineId === line.lineId);
  const tooMuch = async () => {
    const bill = await syncInvoiceFinancialsTx(line.invoiceId, tx);
    return Math.max(0, bill.totalPaidPaise - bill.netPayablePaise);
  };
  const before = own ? 0 : await tooMuch();
  await tx.update(invoiceLine).set({ isActive: 0 }).where(eq(invoiceLine.lineId, line.lineId));
  let paidPaise = 0;
  let overPaise = 0;
  if (own) {
    await tx
      .update(invoiceLine)
      .set({ isActive: 0 })
      .where(and(eq(invoiceLine.invoiceId, line.invoiceId), eq(invoiceLine.source, "late_fine"), eq(invoiceLine.referenceId, own[0])));
    await tx.update(feeCharge).set({ removedBy: params.actorUserId, removedAt: new Date().toISOString().slice(0, 19).replace("T", " "), removeReason: params.reason.slice(0, 255) }).where(eq(feeCharge.lineId, line.lineId));
    const slots = await tx.select().from(feeInstallment).where(eq(feeInstallment.invoiceId, line.invoiceId)).orderBy(asc(feeInstallment.dueDate), asc(feeInstallment.installmentNo));
    paidPaise = toPaise(slots.find((x) => x.installmentId === own[0])?.paidAmount ?? 0);
    let left = paidPaise;
    for (const x of slots) {
      const open = toPaise(x.amount) - toPaise(x.paidAmount);
      if (left <= 0) break;
      if (x.installmentId === own[0] || x.status === "waived" || open <= 0) continue;
      const part = Math.min(left, open);
      left -= part;
      await tx.update(feeInstallment).set({ paidAmount: paiseToRupees(toPaise(x.paidAmount) + part).toFixed(2) }).where(eq(feeInstallment.installmentId, x.installmentId));
    }
    // Paid too much now: it stays here until Refunds gives it back.
    overPaise = left;
    const rest = paiseToRupees(left).toFixed(2);
    await tx.update(feeInstallment).set({ paidAmount: rest, amount: rest }).where(eq(feeInstallment.installmentId, own[0]));
  }
  await rebalanceExistingEnrollmentScheduleTx(line.enrollmentId, tx);
  if (!own) paidPaise = overPaise = Math.max(0, (await tooMuch()) - before);
  await recordAudit(
    { userId: params.actorUserId, action: "fees.invoice_line.remove", entityName: "invoice_line", entityId: line.lineId, oldValue: { description: line.description, amount: line.amount }, newValue: { reason: params.reason, wasPaid: paidPaise / 100 } },
    tx,
  );
  return { enrollmentId: line.enrollmentId, paidPaise, overPaise };
}

/** Takes an extra charge off the bill again. Only charges typed by the office, and only while nothing was paid on them. */
export async function removeExtraCharge(params: {
  lineId: number;
  reason: string;
  actorUserId: number;
}): Promise<{ enrollmentId: number; description: string; amount: number }> {
  return withTransaction(async (tx) => {
    const [line] = await tx
      .select({
        lineId: invoiceLine.lineId,
        invoiceId: invoiceLine.invoiceId,
        enrollmentId: invoice.enrollmentId,
        description: invoiceLine.description,
        amount: invoiceLine.amount,
        source: invoiceLine.source,
        referenceId: invoiceLine.referenceId,
        isActive: invoiceLine.isActive,
      })
      .from(invoiceLine)
      .innerJoin(invoice, eq(invoiceLine.invoiceId, invoice.invoiceId))
      .where(eq(invoiceLine.lineId, params.lineId))
      .limit(1);
    if (!line || line.source !== "extra_charge") throw new Error("This charge was not found.");
    await tx.execute(sql`SELECT invoice_id FROM invoice WHERE invoice_id = ${line.invoiceId} FOR UPDATE`);
    if (line.isActive !== 1) throw new Error("This charge was already removed.");
    if (line.referenceId !== null) throw new Error("This charge comes from another section of the ERP. It is changed there.");

    const own = [...(await listChargesTx(line.invoiceId, tx))].find(([, c]) => c.lineId === line.lineId);
    if (own) {
      const [inst] = await tx.select().from(feeInstallment).where(eq(feeInstallment.installmentId, own[0])).limit(1);
      if (toPaise(inst.paidAmount) > 0) {
        throw new Error(`${rupees(Number(inst.paidAmount))} was already paid for it. Ask for a refund first.`);
      }
      // Its late fine goes with it.
      await tx
        .update(invoiceLine)
        .set({ isActive: 0 })
        .where(and(eq(invoiceLine.invoiceId, line.invoiceId), eq(invoiceLine.source, "late_fine"), eq(invoiceLine.referenceId, own[0])));
      await tx
        .update(feeCharge)
        .set({ removedBy: params.actorUserId, removedAt: new Date().toISOString().slice(0, 19).replace("T", " "), removeReason: params.reason })
        .where(eq(feeCharge.lineId, line.lineId));
    }
    await tx.update(invoiceLine).set({ isActive: 0 }).where(eq(invoiceLine.lineId, line.lineId));
    await rebalanceExistingEnrollmentScheduleTx(line.enrollmentId, tx);
    await recordAudit(
      {
        userId: params.actorUserId,
        action: "fees.invoice_line.remove",
        entityName: "invoice_line",
        entityId: line.lineId,
        oldValue: { description: line.description, amount: line.amount },
        newValue: { reason: params.reason },
      },
      tx,
    );
    return { enrollmentId: line.enrollmentId, description: line.description ?? "Charge", amount: Number(line.amount) };
  });
}

// ---- Query Helpers for Counter, Student Self-Service, and Reports -----------

const wasBilled = () => sql`EXISTS (SELECT 1 FROM invoice i WHERE i.enrollment_id = ${enrollment.enrollmentId})`;

/**
 * Current students, and earlier years (promoted, passed out or left) that were billed:
 * what is unpaid there is still owed.
 */
export const currentOrBilled = () => or(eq(enrollment.status, "active"), wasBilled())!;

export async function getStudentFeeAccount(
  enrollmentId: number,
): Promise<StudentFeeAccountDTO | null> {
  const enRows = await db
    .select({
      enrollmentId: enrollment.enrollmentId,
      studentId: student.studentId,
      admissionNo: student.admissionNo,
      rollNo: rollNoShown,
      studentName: student.name,
      studentEmail: student.email,
      studentPhone: student.phone,
      categoryId: student.categoryId,
      programmeId: programme.programmeId,
      programmeName: programme.name,
      batchId: batch.batchId,
      batchName: batch.name,
      ayId: academicYear.ayId,
      ayLabel: academicYear.label,
      sectionName: section.name,
      yearNo: enrollment.yearNo,
      isHosteller: enrollment.isHosteller,
    })
    .from(enrollment)
    .innerJoin(student, eq(enrollment.studentId, student.studentId))
    .innerJoin(batch, eq(enrollment.batchId, batch.batchId))
    .innerJoin(programme, eq(batch.programmeId, programme.programmeId))
    .innerJoin(academicYear, eq(enrollment.ayId, academicYear.ayId))
    .leftJoin(section, eq(enrollment.sectionId, section.sectionId))
    .where(eq(enrollment.enrollmentId, enrollmentId))
    .limit(1);

  if (enRows.length === 0) return null;
  const en = enRows[0];

  const [planRows, invRows, conRows, dues] = await Promise.all([
    db
      .select({
        id: studentFeePlan.id,
        structureId: studentFeePlan.structureId,
        structureName: feeStructure.name,
        paymentPlanId: studentFeePlan.paymentPlanId,
        paymentPlanName: paymentPlan.name,
        chosenOn: studentFeePlan.chosenOn,
      })
      .from(studentFeePlan)
      .innerJoin(feeStructure, eq(studentFeePlan.structureId, feeStructure.structureId))
      .innerJoin(paymentPlan, eq(studentFeePlan.paymentPlanId, paymentPlan.planId))
      .where(eq(studentFeePlan.enrollmentId, enrollmentId))
      .limit(1),
    db
      .select()
      .from(invoice)
      .where(eq(invoice.enrollmentId, enrollmentId))
      .orderBy(asc(invoice.invoiceId))
      .limit(1),
    db
      .select({
        concessionId: concession.concessionId,
        headId: concession.headId,
        headName: feeHead.name,
        amount: concession.amount,
        reason: concession.reason,
        isActive: concession.isActive,
        createdAt: concession.createdAt,
      })
      .from(concession)
      .leftJoin(feeHead, eq(concession.headId, feeHead.headId))
      .where(eq(concession.enrollmentId, enrollmentId))
      .orderBy(desc(concession.concessionId)),
    getDues(enrollmentId),
  ]);

  const inv = invRows[0] ?? null;
  if (!inv) {
    return {
      enrollment: { ...en, isHosteller: en.isHosteller === 1 },
      assignedPlan: planRows[0] ?? null,
      invoice: null,
      lines: [],
      installments: [],
      concessions: conRows.map((c) => ({
        ...c,
        amount: Number(c.amount),
        isActive: c.isActive === 1,
      })),
      payments: [],
      refunds: [],
      dues,
      applicableLateFine: { totalFine: 0, postedUnpaidFine: 0, postedUnpaidByInstallment: {}, breakdown: [] },
    };
  }

  const [linesRows, instRows, payRows, rules, charges] = await Promise.all([
    db
      .select({
        lineId: invoiceLine.lineId,
        headId: invoiceLine.headId,
        headName: feeHead.name,
        description: invoiceLine.description,
        amount: invoiceLine.amount,
        source: invoiceLine.source,
        referenceId: invoiceLine.referenceId,
      })
      .from(invoiceLine)
      .leftJoin(feeHead, eq(invoiceLine.headId, feeHead.headId))
      .where(and(eq(invoiceLine.invoiceId, inv.invoiceId), eq(invoiceLine.isActive, 1)))
      .orderBy(asc(invoiceLine.lineId)),
    db
      .select()
      .from(feeInstallment)
      .where(eq(feeInstallment.invoiceId, inv.invoiceId))
      .orderBy(asc(feeInstallment.dueDate), asc(feeInstallment.installmentNo)),
    db
      .select({
        paymentId: payment.paymentId,
        amount: payment.amount,
        mode: payment.mode,
        modeLabel: masterValue.label,
        transactionRef: payment.transactionRef,
        paidOn: payment.paidOn,
        gatewayStatus: payment.gatewayStatus,
        isReversal: payment.isReversal,
        reversedPaymentId: payment.reversedPaymentId,
        notes: payment.notes,
        staffName: staff.name,
        userName: userAccount.username,
        receiptId: receipt.receiptId,
        receiptNo: receipt.receiptNo,
        reprintCount: receipt.reprintCount,
      })
      .from(payment)
      .leftJoin(masterValue, eq(payment.modeId, masterValue.valueId))
      .leftJoin(staff, eq(payment.receivedBy, staff.staffId))
      .leftJoin(userAccount, eq(payment.receivedByUserId, userAccount.userId))
      .leftJoin(receipt, eq(receipt.paymentId, payment.paymentId))
      .where(eq(payment.invoiceId, inv.invoiceId))
      .orderBy(desc(payment.paidOn), desc(payment.paymentId)),
    loadActiveLateFeeRuleInputs(db),
    listChargesTx(inv.invoiceId, db),
  ]);

  const payIds = payRows.map((p) => p.paymentId);
  const refundRows =
    payIds.length > 0
      ? await db
          .select()
          .from(refund)
          .where(inArray(refund.paymentId, payIds))
          .orderBy(desc(refund.refundId))
      : [];

  const voidedBy = new Map(payRows.flatMap((p) => (p.reversedPaymentId !== null && isVoidKind(p.gatewayStatus) ? [[p.reversedPaymentId, p.gatewayStatus] as const] : [])));
  const refundedByPayment = new Map<number, number>();
  for (const rf of refundRows) {
    if (rf.status !== "rejected") {
      refundedByPayment.set(
        rf.paymentId,
        (refundedByPayment.get(rf.paymentId) ?? 0) + Number(rf.amount),
      );
    }
  }

  const today = todayCollegeIso();
  const fineEval = calculateApplicableLateFine({
    installments: instRows.map((i) => ({
      installmentNo: i.installmentNo,
      dueDate: i.dueDate,
      amountPaise: toPaise(i.amount),
      paidPaise: toPaise(i.paidAmount),
      waivedFinePaise: toPaise(i.waivedFine),
      billedFinePaise: toPaise(i.fineBilled),
      status: i.status as InstallmentStatus,
    })),
    rules,
    invoiceHeadIds: linesRows.map((l) => l.headId),
    asOfDateIso: today,
  });
  const waivable = planLateFineWaiver(
    instRows.map((i) => ({
      installmentId: i.installmentId,
      amountPaise: toPaise(i.amount),
      paidPaise: toPaise(i.paidAmount),
      billedFinePaise: toPaise(i.fineBilled),
      waivedFinePaise: toPaise(i.waivedFine),
      status: i.status as InstallmentStatus,
    })),
  );

  return {
    enrollment: { ...en, isHosteller: en.isHosteller === 1 },
    assignedPlan: planRows[0] ?? null,
    invoice: {
      invoiceId: inv.invoiceId,
      invoiceNo: inv.invoiceNo,
      issuedOn: inv.issuedOn,
      dueDate: inv.dueDate,
      totalAmount: dues.totalAmount,
      discountAmount: dues.discountAmount,
      fineAmount: dues.fineAmount,
      netTotal: dues.netTotal,
      totalPaid: dues.totalPaid,
      balanceDue: dues.totalDue,
      status: dues.status,
    },
    lines: linesRows.map((l) => ({
      lineId: l.lineId,
      headId: l.headId,
      headName: l.headName,
      description: l.description ?? l.headName ?? "Fee Line",
      amount: Number(l.amount),
      source: l.source,
      referenceId: l.referenceId,
    })),
    installments: instRows
      .filter((i) => !(i.status === "waived" && toPaise(i.amount) === 0))
      .map((i) => {
        const amt = Number(i.amount);
        const paid = Number(i.paidAmount);
        const derivedStatus = deriveInstallmentStatus({
          amountPaise: toPaise(amt),
          paidPaise: toPaise(paid),
          dueDate: i.dueDate,
          asOfDateIso: today,
          currentStatus: i.status as InstallmentStatus,
        });
        return {
          installmentId: i.installmentId,
          installmentNo: i.installmentNo,
          chargeName: charges.get(i.installmentId)?.description ?? null,
          chargeLineId: charges.get(i.installmentId)?.lineId ?? null,
          dueDate: i.dueDate,
          amount: amt,
          paidAmount: paid,
          balanceDue: paiseToRupees(Math.max(0, toPaise(amt) - toPaise(paid))),
          waivedFine: Number(i.waivedFine),
          status: derivedStatus,
        };
      }),
    concessions: conRows.map((c) => ({
      ...c,
      amount: Number(c.amount),
      isActive: c.isActive === 1,
    })),
    payments: payRows.map((p) => ({
      paymentId: p.paymentId,
      amount: Number(p.amount),
      mode: p.mode,
      modeLabel: paymentModeLabel(p.mode, p.modeLabel),
      transactionRef: p.transactionRef,
      paidOn: p.paidOn,
      receivedByName: p.staffName ?? p.userName ?? "System",
      gatewayStatus: p.gatewayStatus,
      isReversal: p.isReversal === 1,
      reversedPaymentId: p.reversedPaymentId,
      notes: p.notes,
      receiptId: p.receiptId,
      receiptNo: p.receiptNo,
      reprintCount: p.reprintCount ?? 0,
      refundedAmount: refundedByPayment.get(p.paymentId) ?? 0,
      voided: isVoidKind(p.gatewayStatus) ? p.gatewayStatus : (voidedBy.get(p.paymentId) ?? null),
    })),
    refunds: refundRows.map((rf) => ({
      refundId: rf.refundId,
      paymentId: rf.paymentId,
      kind: rf.kind,
      amount: Number(rf.amount),
      reason: rf.reason,
      status: rf.status,
      processedOn: rf.processedOn,
      decisionNote: rf.decisionNote,
      createdAt: rf.createdAt,
    })),
    dues,
    applicableLateFine: {
      totalFine: fineEval.totalFineRupees,
      postedUnpaidFine: paiseToRupees(waivable.totalPaise),
      postedUnpaidByInstallment: Object.fromEntries(
        waivable.items.map((w) => [w.installmentId, paiseToRupees(w.waivePaise)]),
      ),
      breakdown: fineEval.breakdown.map((b) => ({
        installmentNo: b.installmentNo,
        dueDate: b.dueDate,
        overdueDays: b.overdueDays,
        chargeableDays: b.chargeableDays,
        fineAmount: paiseToRupees(b.finePaise),
      })),
    },
  };
}

export async function getActiveStudentEnrollmentForUser(userId: number) {
  const rows = await db
    .select({
      enrollmentId: enrollment.enrollmentId,
      studentId: student.studentId,
      studentName: student.name,
    })
    .from(student)
    .innerJoin(enrollment, eq(enrollment.studentId, student.studentId))
    .where(eq(student.userId, userId))
    .orderBy(desc(sql`${enrollment.status} = 'active'`), desc(enrollment.enrollmentId))
    .limit(1);
  return rows[0] ?? null;
}
