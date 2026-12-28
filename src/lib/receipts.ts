/** All receipts, and the two ways one stops counting: cancelled, or its cheque came back. */
import { and, asc, desc, eq, gte, inArray, isNotNull, lt, ne, or, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/mysql-core";

import { db, withTransaction } from "@/db";
import {
  batch,
  cashDayClose,
  enrollment,
  feeInstallment,
  institution,
  invoice,
  masterValue,
  payment,
  programme,
  receipt,
  receiptCancel,
  refund,
  role,
  staff,
  student,
  userAccount,
  userRole,
} from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import { createInvoiceLine, enteredOnSql, rebalanceExistingEnrollmentScheduleTx, syncInvoiceFinancialsTx } from "@/lib/billing";
import { deallocateRefundFromInstallments, type InstallmentStatus } from "@/lib/billing-math";
import { listPayModes } from "@/lib/counter";
import { isDuplicate, isMissingTable } from "@/lib/db-errors";
import { addDaysIsoUtc, paiseToRupees, toPaise } from "@/lib/fee-calc";
import { collegeTime, todayCollegeIso } from "@/lib/fees";
import { rupees } from "@/lib/fees-overview-rules";
import { formatIndiaDate } from "@/lib/leave-rules";
import { dispatchOutboxIds, queueMessage } from "@/lib/messaging/outbox";
import { saveVoidHeads } from "@/lib/payment-heads";
import {
  cancelRefusal,
  isInternal,
  isVoidKind,
  returnDateProblem,
  VOID_KINDS,
  type ReceiptFilter,
  type ReceiptRow,
  type VoidKind,
} from "@/lib/receipt-rules";
import { paymentModeLabel } from "@/lib/refund-rules";
import { rollNoShown } from "@/lib/roll-no";
import { listPrincipalUserIds } from "@/lib/staff-leave";
import { sendUpdate } from "@/lib/user-updates";

export const RECEIPTS_PATH = "/fees/receipts";
/** Who may see everybody's receipts. */
export const RECEIPTS_VIEW = ["fees.payment.collect", "fees.billing.view"];
const NEEDS_75 = "Receipts can be cancelled after database change 75 is run.";

// ---- The list ----------------------------------------------------------------------

const voided = alias(payment, "voided");
const cashier = alias(staff, "cashier");
/** Refunds paid out of a payment, as a positive amount. */
const givenBack = sql<string>`COALESCE((SELECT -SUM(b.amount) FROM payment b WHERE b.reversed_payment_id = payment.payment_id AND COALESCE(b.gateway_status, '') NOT IN ('receipt_cancelled', 'cheque_returned')), 0)`;

function conditions(f: ReceiptFilter): SQL | undefined {
  const like = `%${f.q.replace(/[\\%_]/g, "\\$&")}%`;
  return and(
    f.q
      ? or(...[student.name, student.admissionNo, rollNoShown, receipt.receiptNo, payment.transactionRef].map((c) => sql`${c} LIKE ${like}`))
      : undefined,
    f.from ? gte(payment.paidOn, `${f.from} 00:00:00`) : undefined,
    f.to ? lt(payment.paidOn, `${addDaysIsoUtc(f.to, 1)} 00:00:00`) : undefined,
    f.mode ? eq(payment.mode, f.mode) : undefined,
    f.by ? eq(payment.receivedByUserId, f.by) : undefined,
    f.show === "cancelled" ? eq(voided.gatewayStatus, "receipt_cancelled") : undefined,
    f.show === "returned" ? eq(voided.gatewayStatus, "cheque_returned") : undefined,
    f.show === "valid" || f.show === "back" ? sql`${voided.paymentId} IS NULL` : undefined,
    f.show === "back" ? sql`${givenBack} > 0` : undefined,
  );
}

export type ReceiptTotals = { count: number; amount: number; givenBack: number; cancelled: number; returned: number };

/** How many receipts match, and the money of those that count. */
export async function sumReceipts(f: ReceiptFilter): Promise<ReceiptTotals> {
  const [row] = await db
    .select({
      count: sql<string>`COUNT(*)`,
      amount: sql<string>`COALESCE(SUM(IF(${voided.paymentId} IS NULL, ${payment.amount}, 0)), 0)`,
      givenBack: sql<string>`COALESCE(SUM(IF(${voided.paymentId} IS NULL, ${givenBack}, 0)), 0)`,
      cancelled: sql<string>`COALESCE(SUM(${voided.gatewayStatus} = 'receipt_cancelled'), 0)`,
      returned: sql<string>`COALESCE(SUM(${voided.gatewayStatus} = 'cheque_returned'), 0)`,
    })
    .from(receipt)
    .innerJoin(payment, eq(receipt.paymentId, payment.paymentId))
    .innerJoin(invoice, eq(payment.invoiceId, invoice.invoiceId))
    .innerJoin(enrollment, eq(invoice.enrollmentId, enrollment.enrollmentId))
    .innerJoin(student, eq(enrollment.studentId, student.studentId))
    .leftJoin(voided, and(eq(voided.reversedPaymentId, payment.paymentId), inArray(voided.gatewayStatus, [...VOID_KINDS])))
    .where(conditions(f));
  return {
    count: Number(row.count),
    amount: Number(row.amount),
    givenBack: Number(row.givenBack),
    cancelled: Number(row.cancelled),
    returned: Number(row.returned),
  };
}

/** The newest first. Without a `page`, all of them. */
export async function listReceipts(f: ReceiptFilter, page?: { size: number; skip: number }): Promise<ReceiptRow[]> {
  const query = db
    .select({
      paymentId: payment.paymentId,
      receiptId: receipt.receiptId,
      receiptNo: receipt.receiptNo,
      paidOn: payment.paidOn,
      enteredOn: enteredOnSql(),
      enrollmentId: enrollment.enrollmentId,
      name: student.name,
      admissionNo: student.admissionNo,
      rollNo: rollNoShown,
      programmeName: programme.name,
      yearNo: enrollment.yearNo,
      amount: payment.amount,
      mode: payment.mode,
      label: masterValue.label,
      number: payment.transactionRef,
      takenBy: sql<string | null>`COALESCE(${cashier.name}, ${userAccount.username})`,
      voided: voided.gatewayStatus,
      reason: voided.notes,
      givenBack,
    })
    .from(receipt)
    .innerJoin(payment, eq(receipt.paymentId, payment.paymentId))
    .innerJoin(invoice, eq(payment.invoiceId, invoice.invoiceId))
    .innerJoin(enrollment, eq(invoice.enrollmentId, enrollment.enrollmentId))
    .innerJoin(student, eq(enrollment.studentId, student.studentId))
    .innerJoin(batch, eq(enrollment.batchId, batch.batchId))
    .innerJoin(programme, eq(batch.programmeId, programme.programmeId))
    .leftJoin(voided, and(eq(voided.reversedPaymentId, payment.paymentId), inArray(voided.gatewayStatus, [...VOID_KINDS])))
    .leftJoin(masterValue, eq(payment.modeId, masterValue.valueId))
    .leftJoin(userAccount, eq(payment.receivedByUserId, userAccount.userId))
    .leftJoin(cashier, eq(payment.receivedBy, cashier.staffId))
    .where(conditions(f))
    .orderBy(desc(payment.paidOn), desc(payment.paymentId));
  const rows = await (page ? query.limit(page.size).offset(page.skip) : query);
  return rows.map(({ label, ...r }) => ({
    ...r,
    mode: r.mode ?? "cash",
    modeLabel: paymentModeLabel(r.mode, label),
    amount: Number(r.amount),
    voided: isVoidKind(r.voided) ? r.voided : null,
    givenBack: Number(r.givenBack),
  }));
}

/** The choices of the filters: the college's ways of paying and any used before, and everybody who took fees. */
export async function listReceiptChoices(): Promise<{ modes: Array<{ code: string; label: string }>; takers: Array<{ userId: number; name: string }> }> {
  const [modes, used, takers] = await Promise.all([
    listPayModes(),
    db.selectDistinct({ code: payment.mode }).from(payment).innerJoin(receipt, eq(receipt.paymentId, payment.paymentId)).where(isNotNull(payment.mode)),
    db
      .selectDistinct({ userId: userAccount.userId, username: userAccount.username, name: staff.name })
      .from(payment)
      .innerJoin(receipt, eq(receipt.paymentId, payment.paymentId))
      .innerJoin(userAccount, eq(payment.receivedByUserId, userAccount.userId))
      .leftJoin(staff, eq(staff.userId, userAccount.userId))
      .orderBy(asc(userAccount.username)),
  ]);
  const known = new Set(modes.map((m) => m.code));
  return {
    modes: [...modes, ...used.flatMap((u) => (u.code && !known.has(u.code) ? [{ code: u.code, label: paymentModeLabel(u.code, null) }] : []))],
    takers: [...new Map(takers.map((t) => [t.userId, { userId: t.userId, name: t.name ?? t.username }])).values()],
  };
}

// ---- One receipt that no longer counts ---------------------------------------------

type Who = { userId: number; collects: boolean; approves: boolean };
type Reader = Pick<typeof db, "select">;

async function isClosed(q: Reader, userId: number | null, day: string): Promise<boolean> {
  if (userId === null) return false;
  const [row] = await q
    .select({ id: cashDayClose.closeId })
    .from(cashDayClose)
    .where(and(eq(cashDayClose.collectorUserId, userId), eq(cashDayClose.closeDate, day), eq(cashDayClose.status, "closed")))
    .limit(1);
  return Boolean(row);
}

/** What this person may do with a receipt that still counts. `why`: they took it, but cancelling is somebody else's now. */
export async function receiptRights(
  r: { paidOn: string; enteredOn: string; modeCode: string; gatewayStatus: string | null; receivedByUserId: number | null; voided: unknown; givenBack: unknown },
  who: Who,
): Promise<{ cancel: boolean; chequeBack: boolean; why: string | null }> {
  const none = { cancel: false, chequeBack: false, why: null };
  if (r.voided || r.givenBack || isInternal({ mode: r.modeCode, gatewayStatus: r.gatewayStatus }) || !(who.collects || who.approves)) return none;
  const refusal = cancelRefusal({
    ...who,
    takenBy: r.receivedByUserId,
    enteredOn: r.enteredOn,
    today: todayCollegeIso(),
    dayClosed: await isClosed(db, r.receivedByUserId, r.enteredOn),
  });
  return { cancel: refusal === null, chequeBack: r.modeCode === "cheque" && who.approves, why: r.receivedByUserId === who.userId ? refusal : null };
}

/**
 * Takes a receipt off the books. The payment and its number stay; a row with the same amount
 * below zero makes the money due again. That row goes
 * - for a wrong receipt whose day is still open: into the same day of the same person, so the
 *   day counts as if the receipt had never been there;
 * - after that day was closed, and for a cheque that came back: into nobody's day.
 */
export async function voidReceipt(x: {
  receiptId: number;
  kind: VoidKind;
  reason: string;
  /** The day the cheque came back. */
  returnedOn?: string;
  /** What the bank took for the cheque, in rupees; the student pays it. */
  charge?: number | null;
  who: Who;
}): Promise<{ receiptNo: string; amount: number; enrollmentId: number }> {
  const [found] = await db
    .select({ paymentId: receipt.paymentId, invoiceId: payment.invoiceId, takenBy: payment.receivedByUserId })
    .from(receipt)
    .innerJoin(payment, eq(receipt.paymentId, payment.paymentId))
    .where(eq(receipt.receiptId, x.receiptId))
    .limit(1);
  if (!found) throw new Error("This receipt was not found.");
  const today = todayCollegeIso();
  const cheque = x.kind === "cheque_returned";

  const done = await withTransaction(async (tx) => {
    // First the locks, in the order payments and closing a day take them.
    await tx.execute(sql`SELECT invoice_id FROM invoice WHERE invoice_id = ${found.invoiceId} FOR UPDATE`);
    if (found.takenBy !== null) await tx.execute(sql`SELECT user_id FROM user_account WHERE user_id = ${found.takenBy} FOR UPDATE`);
    await tx.execute(sql`SELECT payment_id FROM payment WHERE payment_id = ${found.paymentId} FOR UPDATE`);

    const [p] = await tx
      .select({
        amount: payment.amount,
        mode: payment.mode,
        modeId: payment.modeId,
        number: payment.transactionRef,
        paidOn: payment.paidOn,
        enteredOn: enteredOnSql(),
        gatewayStatus: payment.gatewayStatus,
        receivedBy: payment.receivedBy,
        receiptNo: receipt.receiptNo,
        enrollmentId: invoice.enrollmentId,
        studentName: student.name,
        email: student.email,
        studentUser: student.userId,
        college: sql<string>`(SELECT name FROM institution ORDER BY institution_id LIMIT 1)`,
      })
      .from(payment)
      .innerJoin(receipt, eq(receipt.paymentId, payment.paymentId))
      .innerJoin(invoice, eq(payment.invoiceId, invoice.invoiceId))
      .innerJoin(enrollment, eq(invoice.enrollmentId, enrollment.enrollmentId))
      .innerJoin(student, eq(enrollment.studentId, student.studentId))
      .where(eq(payment.paymentId, found.paymentId))
      .limit(1);
    if (isInternal(p)) throw new Error("This money did not come over the counter, so its receipt can't be cancelled.");
    const [backs, asked] = await Promise.all([
      tx.select({ status: payment.gatewayStatus }).from(payment).where(eq(payment.reversedPaymentId, found.paymentId)),
      tx.select({ status: refund.status }).from(refund).where(and(eq(refund.paymentId, found.paymentId), ne(refund.status, "rejected"))),
    ]);
    if (backs.some((b) => isVoidKind(b.status))) throw new Error("This receipt was already cancelled.");
    if (backs.length > 0 || asked.some((r) => r.status === "processed")) throw new Error("Money of this receipt was already given back, so it can't be cancelled.");
    if (asked.length > 0) throw new Error("A refund is asked for this receipt. Refuse the refund first.");

    const paidDay = p.paidOn.slice(0, 10);
    const dayClosed = await isClosed(tx, found.takenBy, p.enteredOn);
    if (cheque) {
      if (!x.who.approves) throw new Error("Only somebody who approves refunds can mark a cheque as returned.");
      if (p.mode !== "cheque") throw new Error("This was not paid by cheque.");
      const wrong = returnDateProblem(x.returnedOn ?? "", { paidOn: paidDay, today });
      if (wrong) throw new Error(wrong);
    } else {
      const refusal = cancelRefusal({ ...x.who, takenBy: found.takenBy, enteredOn: p.enteredOn, today, dayClosed });
      if (refusal) throw new Error(refusal);
    }

    const amountPaise = toPaise(p.amount);
    const slots = await tx.select().from(feeInstallment).where(eq(feeInstallment.invoiceId, found.invoiceId)).orderBy(asc(feeInstallment.installmentNo));
    const parts = deallocateRefundFromInstallments({
      installments: slots.map((i) => ({
        installmentId: i.installmentId,
        installmentNo: i.installmentNo,
        dueDate: i.dueDate,
        amountPaise: toPaise(i.amount),
        paidPaise: toPaise(i.paidAmount),
        status: i.status as InstallmentStatus,
      })),
      refundPaise: amountPaise,
      asOfDateIso: today,
      latestDateFirst: true,
    });
    for (const part of parts) {
      await tx
        .update(feeInstallment)
        .set({ paidAmount: paiseToRupees(part.newPaidPaise).toFixed(2), status: part.newStatus })
        .where(eq(feeInstallment.installmentId, part.installmentId));
    }

    const sameDay = !cheque && !dayClosed;
    const on = cheque ? x.returnedOn! : today;
    const [ins] = await tx.insert(payment).values({
      invoiceId: found.invoiceId,
      installmentId: parts[0]?.installmentId ?? null,
      amount: (-paiseToRupees(amountPaise)).toFixed(2),
      mode: p.mode,
      modeId: p.modeId,
      transactionRef: p.number,
      paidOn: sameDay ? p.paidOn : `${on} ${on === today ? collegeTime() : "00:00:00"}`,
      receivedBy: sameDay ? p.receivedBy : null,
      receivedByUserId: sameDay ? found.takenBy : null,
      gatewayStatus: x.kind,
      idempotencyKey: `void_${found.paymentId}`,
      isReversal: 1,
      reversedPaymentId: found.paymentId,
      notes: x.reason,
    });
    const reversalPaymentId = Number(ins.insertId);
    await saveVoidHeads(tx, { paymentId: reversalPaymentId, invoiceId: found.invoiceId, amountPaise, voidedPaymentId: found.paymentId });
    await rebalanceExistingEnrollmentScheduleTx(p.enrollmentId, tx);

    const charge = cheque && x.charge ? x.charge : null;
    const line = charge
      ? await createInvoiceLine(
          { enrollmentId: p.enrollmentId, description: "Bank charge for a returned cheque", amount: charge, dueDate: today, actorUserId: x.who.userId },
          tx,
        )
      : null;
    const bill = await syncInvoiceFinancialsTx(found.invoiceId, tx, today);
    await tx.insert(receiptCancel).values({
      paymentId: found.paymentId,
      kind: x.kind,
      reversalPaymentId,
      happenedOn: on,
      reason: x.reason,
      chargeLineId: line?.lineId ?? null,
      cancelledBy: x.who.userId,
    });
    await recordAudit(
      {
        userId: x.who.userId,
        action: cheque ? "fees.receipt.cheque_returned" : "fees.receipt.cancel",
        entityName: "receipt",
        entityId: x.receiptId,
        newValue: { receiptNo: p.receiptNo, amount: Number(p.amount), reason: x.reason, on, charge, reversalPaymentId },
      },
      tx,
    );

    const left = rupees(paiseToRupees(Math.max(0, bill.netPayablePaise - bill.totalPaidPaise)));
    const money = rupees(Number(p.amount));
    const what = cheque
      ? `Your cheque${p.number ? ` no. ${p.number}` : ""} of ${money} came back from the bank on ${formatIndiaDate(on)}, so receipt ${p.receiptNo} is not valid any more.${charge ? ` The bank charge of ${rupees(charge)} is added to your fees.` : ""}`
      : `Your receipt ${p.receiptNo} of ${money}, dated ${formatIndiaDate(paidDay)}, was cancelled.`;
    const mail = p.email?.trim()
      ? await queueMessage(
          {
            channel: "email",
            toAddress: p.email,
            subject: `${p.college}: ${cheque ? "your cheque came back" : `receipt ${p.receiptNo} cancelled`}`,
            body: `Dear ${p.studentName},\n\n${what}\n\nReason: ${x.reason}\n\nTo pay now: ${left}\n\nIf you did not expect this, please ask at the college office.`,
            relatedEntity: "receipt",
            relatedId: x.receiptId,
          },
          tx,
        )
      : null;
    return { ...p, what, left, mail, amount: Number(p.amount) };
  }).catch((e) => {
    if (isMissingTable(e)) throw new Error(NEEDS_75);
    if (isDuplicate(e)) throw new Error("This receipt was already cancelled.");
    throw e;
  });

  // Saved: a message that can't go must not look like a failure.
  try {
    const [by] = await db
      .select({ name: sql<string>`COALESCE(${staff.name}, ${userAccount.username})` })
      .from(userAccount)
      .leftJoin(staff, eq(staff.userId, userAccount.userId))
      .where(eq(userAccount.userId, x.who.userId))
      .limit(1);
    const kind = cheque ? "receipt.cheque" : "receipt.cancelled";
    await sendUpdate(await listWatchers(x.who.userId), {
      kind,
      title: `${cheque ? "Cheque returned" : "Receipt cancelled"}: ${rupees(done.amount)}, ${done.studentName}`,
      body: `${done.receiptNo}, by ${by?.name ?? "somebody"}. ${x.reason}`,
      link: `${RECEIPTS_PATH}/${x.receiptId}`,
    });
    await sendUpdate([done.studentUser], { kind, title: cheque ? "Your cheque came back" : `Receipt ${done.receiptNo} was cancelled`, body: `${done.what} To pay now: ${done.left}.`, link: "/fees/my" });
    await dispatchOutboxIds([done.mail]);
  } catch (e) {
    console.error("[fees] telling about a cancelled receipt:", e);
  }
  return { receiptNo: done.receiptNo, amount: done.amount, enrollmentId: done.enrollmentId };
}

/** The Principal; the super admins when no Principal has a login. Never whoever did it. */
export async function listWatchers(except: number): Promise<number[]> {
  const principals = [...(await listPrincipalUserIds())];
  const ids =
    principals.length > 0
      ? principals
      : (
          await db
            .selectDistinct({ userId: userRole.userId })
            .from(userRole)
            .innerJoin(role, eq(userRole.roleId, role.roleId))
            .where(and(eq(role.isActive, 1), eq(role.isSuper, 1)))
        ).map((r) => r.userId);
  return ids.filter((id) => id !== except);
}

export async function getCollegeName(): Promise<string> {
  const [row] = await db.select({ name: institution.name }).from(institution).orderBy(asc(institution.institutionId)).limit(1);
  return row?.name ?? "";
}
