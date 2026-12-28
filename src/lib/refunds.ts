/**
 * Money that goes back to a student, in three steps: somebody asks, somebody else approves, and
 * whoever hands the money over marks it as paid. One request (`refund_request`, migration 76)
 * may take from several payments; each part is a row of `refund`, and paying it writes a payment
 * below zero. Approving is where the bill changes: the caution deposit comes off it, and what is
 * left when the student left the college.
 */
import { and, asc, desc, eq, gte, inArray, like, lt, ne, or, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/mysql-core";

import type { Tx } from "@/db";
import { db, withTransaction } from "@/db";
import {
  academicYear,
  batch,
  enrollment,
  feeHead,
  feeInstallment,
  institution,
  invoice,
  invoiceLine,
  masterValue,
  payment,
  programme,
  receipt,
  refund,
  refundRequest,
  refundRequestPart,
  staff,
  student,
  userAccount,
} from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import { getDues, recordFeePayment, rebalanceExistingEnrollmentScheduleTx, syncInvoiceFinancialsTx } from "@/lib/billing";
import { deallocateRefundFromInstallments, type InstallmentStatus } from "@/lib/billing-math";
import { yearLabel } from "@/lib/counter-rules";
import { isMissingTable } from "@/lib/db-errors";
import { addDaysIsoUtc, paiseToRupees, toPaise, toSignedPaise } from "@/lib/fee-calc";
import { isDayClosedTx } from "@/lib/day-close";
import { collegeTime, todayCollegeIso } from "@/lib/fees";
import { rupees } from "@/lib/fees-overview-rules";
import { getMaster } from "@/lib/masters";
import { dispatchOutboxIds, queueMessage } from "@/lib/messaging/outbox";
import { saveRefundHeads } from "@/lib/payment-heads";
import { hasLeftCollege } from "@/lib/promotion-rules";
import {
  afterRefundPaise,
  cautionDepositHeld,
  CREDIT_TRANSFER_MODE,
  creditBalancePaise,
  depositOutPaise,
  openClaimsPaise,
  paymentModeLabel,
  pickPaymentsForCreditRefund,
  readPayout,
  refundNo,
  validateCreditClaim,
  type BillNow,
  type RefundFilter,
  type RefundKind,
  type RefundRow,
} from "@/lib/refund-rules";
import { rollNoShown } from "@/lib/roll-no";
import { sendUpdate } from "@/lib/user-updates";
import { isVoided } from "@/lib/void-payments";

/** Something the office can read; anything else is a fault. */
export class RefundError extends Error {}

export const REFUNDS_PATH = "/fees/refunds";
export const REFUNDS_VIEW = ["fees.refund.approve", "fees.refund.request", "fees.payment.collect", "fees.billing.view"];
const NEEDS_76 = "Refunds work after database change 76 is run.";
const now = () => `${todayCollegeIso()} ${collegeTime()}`;

type Reader = Tx | typeof db;

/** Before migration 76 there is nothing to show, and nothing can be asked. */
async function orNone<T>(work: Promise<T>, none: T): Promise<T> {
  try {
    return await work;
  } catch (e) {
    if (isMissingTable(e)) return none;
    throw e;
  }
}
const needs76 = (e: unknown): never => {
  throw isMissingTable(e) ? new RefundError(NEEDS_76) : e;
};

async function primaryInvoice(enrollmentId: number, q: Reader) {
  const [inv] = await q
    .select({ invoiceId: invoice.invoiceId })
    .from(invoice)
    .where(eq(invoice.enrollmentId, enrollmentId))
    .orderBy(asc(invoice.invoiceId))
    .limit(1);
  return inv ?? null;
}

/** Payments that count, and the refunds taken from them. */
async function invoiceRefundsAndPayments(invoiceId: number, q: Reader) {
  const pays = await q
    .select({ paymentId: payment.paymentId, paidOn: payment.paidOn, amount: payment.amount, isReversal: payment.isReversal })
    .from(payment)
    // A cancelled receipt has no money to give back.
    .where(and(eq(payment.invoiceId, invoiceId), sql`NOT ${isVoided()}`));
  const ids = pays.map((p) => p.paymentId);
  const refunds = ids.length
    ? await q
        .select({ refundId: refund.refundId, paymentId: refund.paymentId, kind: refund.kind, status: refund.status, amount: refund.amount })
        .from(refund)
        .where(inArray(refund.paymentId, ids))
    : [];
  return { pays, refunds: refunds.map((r) => ({ ...r, amountPaise: toPaise(r.amount) })) };
}

async function depositHeld(invoiceId: number, q: Reader) {
  const lines = await q
    .select({ headId: invoiceLine.headId, headName: feeHead.name, isRefundable: feeHead.isRefundable, source: invoiceLine.source, amount: invoiceLine.amount })
    .from(invoiceLine)
    .leftJoin(feeHead, eq(invoiceLine.headId, feeHead.headId))
    .where(and(eq(invoiceLine.invoiceId, invoiceId), eq(invoiceLine.isActive, 1)));
  const heads = cautionDepositHeld(lines.map((l) => ({ ...l, isRefundable: l.isRefundable === 1, amountPaise: toSignedPaise(l.amount) }))).filter((h) => h.heldPaise > 0);
  return { heads, heldPaise: heads.reduce((n, h) => n + h.heldPaise, 0) };
}

// ---- What can be given back -------------------------------------------------------

export type RefundOptions = {
  /** Paid beyond the bill. */
  creditBalance: number;
  /** Of that, already asked back. */
  creditAsked: number;
  availableCredit: number;
  /** The caution deposit still on the bill. */
  deposit: number;
  depositAsked: boolean;
  /** The same student's other years with something left to pay. */
  otherYears: Array<{ enrollmentId: number; label: string; due: number }>;
};

export async function getRefundOptions(enrollmentId: number): Promise<RefundOptions> {
  const inv = await primaryInvoice(enrollmentId, db);
  if (!inv) return { creditBalance: 0, creditAsked: 0, availableCredit: 0, deposit: 0, depositAsked: false, otherYears: [] };
  const [dues, { heldPaise }, { refunds }, [en], waiting] = await Promise.all([
    getDues(enrollmentId),
    depositHeld(inv.invoiceId, db),
    invoiceRefundsAndPayments(inv.invoiceId, db),
    db.select({ studentId: enrollment.studentId }).from(enrollment).where(eq(enrollment.enrollmentId, enrollmentId)).limit(1),
    orNone(
      db
        .select({ id: refundRequest.requestId })
        .from(refundRequest)
        .where(and(eq(refundRequest.enrollmentId, enrollmentId), eq(refundRequest.kind, "caution_deposit"), eq(refundRequest.status, "asked")))
        .limit(1),
      [],
    ),
  ]);
  const credit = toPaise(dues.creditBalance);
  const open = Math.min(credit, openClaimsPaise(refunds));
  const others =
    en && credit > 0
      ? await db
          .select({ enrollmentId: enrollment.enrollmentId, programmeName: programme.name, yearNo: enrollment.yearNo, ayLabel: academicYear.label })
          .from(enrollment)
          .innerJoin(batch, eq(enrollment.batchId, batch.batchId))
          .innerJoin(programme, eq(batch.programmeId, programme.programmeId))
          .innerJoin(academicYear, eq(enrollment.ayId, academicYear.ayId))
          .where(and(eq(enrollment.studentId, en.studentId), ne(enrollment.enrollmentId, enrollmentId)))
          .orderBy(asc(enrollment.yearNo))
      : [];
  const otherDues = await Promise.all(others.map((o) => getDues(o.enrollmentId)));
  return {
    creditBalance: paiseToRupees(credit),
    creditAsked: paiseToRupees(open),
    availableCredit: paiseToRupees(credit - open),
    deposit: paiseToRupees(heldPaise),
    depositAsked: waiting.length > 0,
    otherYears: others
      .map((o, i) => ({ enrollmentId: o.enrollmentId, label: `${o.programmeName}, ${yearLabel(o.yearNo)}, ${o.ayLabel}`, due: otherDues[i].totalDue }))
      .filter((o) => o.due > 0),
  };
}

// ---- Asking -------------------------------------------------------------------------

export type AskRefund = {
  enrollmentId: number;
  kind: RefundKind;
  /** Of a refund of fees: the payment it comes from. */
  paymentId?: number;
  /** Not for the deposit, whose amount follows from the bill. */
  amountPaise?: number;
  /** The student left the college: approving takes the rest off the bill. */
  studentLeft?: boolean;
  /** Of money that moves: the other year. */
  targetEnrollmentId?: number | null;
  reason: string;
  actorUserId: number;
};

export async function askRefund(x: AskRefund, externalTx?: Tx): Promise<{ requestId: number; amountPaise: number }> {
  const reason = x.reason.trim();
  if (reason.length < 3) throw new RefundError("Write the reason.");
  if (reason.length > 200) throw new RefundError("The reason is too long.");
  const studentLeft = Boolean(x.studentLeft) && (x.kind === "payment" || x.kind === "caution_deposit");
  const inv = await primaryInvoice(x.enrollmentId, externalTx ?? db);
  if (!inv) throw new RefundError("This student has no bill for this year.");

  const run = async (tx: Tx) => {
    // Payments, cancelling and the other steps lock the bill too.
    await tx.execute(sql`SELECT invoice_id FROM invoice WHERE invoice_id = ${inv.invoiceId} FOR UPDATE`);
    if (studentLeft) {
      const [s] = await tx
        .select({ name: student.name, status: student.status })
        .from(enrollment)
        .innerJoin(student, eq(enrollment.studentId, student.studentId))
        .where(eq(enrollment.enrollmentId, x.enrollmentId))
        .limit(1);
      if (!s || !hasLeftCollege(s.status)) throw new RefundError(`${s?.name ?? "This student"} is still a student here. Change the status in Students first.`);
    }
    const [fin, { pays, refunds }] = [await syncInvoiceFinancialsTx(inv.invoiceId, tx, todayCollegeIso()), await invoiceRefundsAndPayments(inv.invoiceId, tx)];
    const bill: BillNow = { netPaise: fin.netPayablePaise, paidPaise: fin.totalPaidPaise, otherOpenPaise: openClaimsPaise(refunds) };
    const taken = new Map<number, number>();
    for (const r of refunds) if (r.status !== "rejected") taken.set(r.paymentId, (taken.get(r.paymentId) ?? 0) + r.amountPaise);

    let amountPaise = Math.round(x.amountPaise ?? 0);
    let depositPaise: number | null = null;
    let parts: Array<{ paymentId: number; amountPaise: number }>;
    if (x.kind === "payment") {
      const p = pays.find((r) => r.paymentId === x.paymentId);
      if (!p || p.isReversal === 1 || Number(p.amount) <= 0) throw new RefundError("This payment can't be given back. Load the page again.");
      if (amountPaise <= 0) throw new RefundError("Enter an amount greater than zero.");
      const room = toPaise(p.amount) - (taken.get(p.paymentId) ?? 0);
      if (room <= 0) throw new RefundError("All of this payment was already given back or asked for.");
      if (amountPaise > room) throw new RefundError(`Only ${rupees(room / 100)} of this payment can be given back.`);
      parts = [{ paymentId: p.paymentId, amountPaise }];
    } else {
      if (x.kind === "caution_deposit") {
        const [{ heldPaise }, [waits]] = [
          await depositHeld(inv.invoiceId, tx),
          await tx
            .select({ id: refundRequest.requestId })
            .from(refundRequest)
            .where(and(eq(refundRequest.enrollmentId, x.enrollmentId), eq(refundRequest.kind, "caution_deposit"), eq(refundRequest.status, "asked")))
            .limit(1),
        ];
        if (waits) throw new RefundError("The caution deposit was already asked back.");
        if (heldPaise <= 0) throw new RefundError("No caution deposit is held on this bill.");
        depositPaise = heldPaise;
        amountPaise = depositOutPaise(bill, heldPaise, studentLeft);
      } else {
        const problem = validateCreditClaim({
          kind: x.kind,
          amountPaise,
          availableCreditPaise: creditBalancePaise(bill.netPaise, bill.paidPaise) - bill.otherOpenPaise,
          target: x.kind === "credit_transfer" && x.targetEnrollmentId ? await targetOf(x.enrollmentId, x.targetEnrollmentId, tx) : null,
        });
        if (problem) throw new RefundError(problem);
      }
      const picked =
        amountPaise > 0
          ? pickPaymentsForCreditRefund(
              pays.map((p) => ({
                paymentId: p.paymentId,
                paidOn: p.paidOn,
                amountPaise: toPaise(p.amount),
                isReversal: p.isReversal === 1,
                committedPaise: taken.get(p.paymentId) ?? 0,
              })),
              amountPaise,
            )
          : [];
      if (!picked) throw new RefundError("The payments of this bill can't cover that amount.");
      parts = picked;
    }

    const target = x.kind === "credit_transfer" ? (x.targetEnrollmentId ?? null) : null;
    const [ins] = await tx.insert(refundRequest).values({
      enrollmentId: x.enrollmentId,
      kind: x.kind,
      amount: (amountPaise / 100).toFixed(2),
      deposit: depositPaise === null ? null : (depositPaise / 100).toFixed(2),
      reason,
      studentLeft: studentLeft ? 1 : 0,
      targetEnrollmentId: target,
      askedBy: x.actorUserId,
      askedAt: now(),
    });
    const requestId = Number(ins.insertId);
    for (const p of parts) {
      const [row] = await tx.insert(refund).values({
        paymentId: p.paymentId,
        kind: x.kind,
        amount: (p.amountPaise / 100).toFixed(2),
        reason,
        status: "requested",
        requestedBy: x.actorUserId,
        targetEnrollmentId: target,
      });
      await tx.insert(refundRequestPart).values({ refundId: Number(row.insertId), requestId });
    }
    await recordAudit(
      {
        userId: x.actorUserId,
        action: "fees.refund.request",
        entityName: "refund_request",
        entityId: requestId,
        newValue: { kind: x.kind, amount: amountPaise / 100, deposit: depositPaise === null ? null : depositPaise / 100, studentLeft, reason, targetEnrollmentId: target, parts },
      },
      tx,
    );
    return { requestId, amountPaise };
  };
  return (externalTx ? run(externalTx) : withTransaction(run)).catch(needs76);
}

/** The other year of a move, with what is left to pay there after the moves already waiting. */
async function targetOf(fromId: number, toId: number, tx: Tx) {
  const rows = await tx
    .select({ enrollmentId: enrollment.enrollmentId, studentId: enrollment.studentId })
    .from(enrollment)
    .where(inArray(enrollment.enrollmentId, [fromId, toId]));
  const from = rows.find((r) => r.enrollmentId === fromId);
  const to = rows.find((r) => r.enrollmentId === toId);
  if (!to) return null;
  const [coming] = await tx
    .select({ total: sql<string>`COALESCE(SUM(${refundRequest.amount}), 0)` })
    .from(refundRequest)
    .where(and(eq(refundRequest.kind, "credit_transfer"), eq(refundRequest.targetEnrollmentId, toId), eq(refundRequest.status, "asked")));
  return {
    sameStudent: from?.studentId === to.studentId,
    sameEnrollment: fromId === toId,
    duePaise: Math.max(0, toPaise((await getDues(toId)).totalDue) - toPaise(coming?.total ?? 0)),
  };
}

// ---- Deciding ----------------------------------------------------------------------

type Request = typeof refundRequest.$inferSelect;

/** Locks the bill (and the other year's, for a move) and then the request, and reads it. */
async function step<T>(requestId: number, work: (tx: Tx, r: Request, invoiceId: number) => Promise<T>, externalTx?: Tx): Promise<T> {
  const q = externalTx ?? db;
  const [found] = await q
    .select({ enrollmentId: refundRequest.enrollmentId, target: refundRequest.targetEnrollmentId })
    .from(refundRequest)
    .where(eq(refundRequest.requestId, requestId))
    .limit(1)
    .catch(needs76);
  if (!found) throw new RefundError("This refund was not found.");
  const [own, other] = [await primaryInvoice(found.enrollmentId, q), found.target ? await primaryInvoice(found.target, q) : null];
  if (!own) throw new RefundError("This student has no bill for this year.");
  const run = async (tx: Tx) => {
    for (const id of [own, other].flatMap((i) => (i ? [i.invoiceId] : [])).sort((m, n) => m - n)) {
      await tx.execute(sql`SELECT invoice_id FROM invoice WHERE invoice_id = ${id} FOR UPDATE`);
    }
    const [r] = await tx.select().from(refundRequest).where(eq(refundRequest.requestId, requestId)).limit(1).for("update");
    return work(tx, r, own.invoiceId);
  };
  return externalTx ? run(externalTx) : withTransaction(run);
}

const loadParts = (requestId: number, q: Reader) =>
  q
    .select({ refundId: refund.refundId, paymentId: refund.paymentId, amount: refund.amount })
    .from(refundRequestPart)
    .innerJoin(refund, eq(refundRequestPart.refundId, refund.refundId))
    .where(eq(refundRequestPart.requestId, requestId))
    .orderBy(asc(refund.refundId));

/** The bill without this request's own claim on it. */
async function billWithout(invoiceId: number, own: ReadonlySet<number>, tx: Tx): Promise<BillNow> {
  const fin = await syncInvoiceFinancialsTx(invoiceId, tx, todayCollegeIso());
  const { refunds } = await invoiceRefundsAndPayments(invoiceId, tx);
  return { netPaise: fin.netPayablePaise, paidPaise: fin.totalPaidPaise, otherOpenPaise: openClaimsPaise(refunds.filter((r) => !own.has(r.refundId))) };
}

const CHANGED = "The bill has changed since this was asked, so the amount is not right any more. Refuse it and ask again.";

export async function approveRefund(x: { requestId: number; actorUserId: number }, externalTx?: Tx): Promise<{ enrollmentId: number; paid: boolean; transferPaymentId: number | null }> {
  const outbox: number[] = [];
  const done = await step(
    x.requestId,
    async (tx, r, invoiceId) => {
      if (r.status !== "asked") throw new RefundError("This was already decided. Load the page again.");
      if (r.askedBy === x.actorUserId) throw new RefundError("You asked for this refund, so somebody else has to approve it.");
      const parts = await loadParts(r.requestId, tx);
      const own = new Set(parts.map((p) => p.refundId));
      const bill = await billWithout(invoiceId, own, tx);
      const amountPaise = toPaise(r.amount);
      const depositPaise = r.deposit === null ? 0 : toPaise(r.deposit);
      const left = r.studentLeft === 1;

      if (left) {
        const [s] = await tx
          .select({ status: student.status })
          .from(enrollment)
          .innerJoin(student, eq(enrollment.studentId, student.studentId))
          .where(eq(enrollment.enrollmentId, r.enrollmentId))
          .limit(1);
        if (!hasLeftCollege(s.status)) throw new RefundError("The student came back to the college. Refuse this and ask again.");
        const [waits] = await tx
          .select({ id: refundRequest.requestId })
          .from(refundRequest)
          .where(and(eq(refundRequest.enrollmentId, r.enrollmentId), eq(refundRequest.status, "asked"), ne(refundRequest.requestId, r.requestId)))
          .limit(1);
        if (waits) throw new RefundError(`Another refund of this student waits (${refundNo(waits.id)}). Decide that one first.`);
      }
      const lines: number[] = [];
      const addLine = async (headId: number | null, description: string, paise: number) => {
        const [ins] = await tx
          .insert(invoiceLine)
          .values({ invoiceId, headId, description: description.slice(0, 255), amount: (-paise / 100).toFixed(2), source: "adjustment", isActive: 1 });
        lines.push(Number(ins.insertId));
      };
      if (r.kind === "caution_deposit") {
        const held = await depositHeld(invoiceId, tx);
        if (held.heldPaise !== depositPaise || depositOutPaise(bill, depositPaise, left) !== amountPaise) throw new RefundError(CHANGED);
        for (const h of held.heads) await addLine(h.headId, `${h.headName} given back`, h.heldPaise);
      } else if (r.kind !== "payment" && amountPaise > creditBalancePaise(bill.netPaise, bill.paidPaise) - bill.otherOpenPaise) {
        throw new RefundError(CHANGED);
      }
      const { closedPaise } = afterRefundPaise(bill, { kind: r.kind, amountPaise, depositPaise, studentLeft: left });
      if (closedPaise > 0) await addLine(null, "Not to be paid, the student left", closedPaise);
      if (lines.length > 0) await rebalanceExistingEnrollmentScheduleTx(r.enrollmentId, tx);

      await tx
        .update(refundRequest)
        .set({ status: "approved", decidedBy: x.actorUserId, decidedAt: now(), billLines: lines })
        .where(eq(refundRequest.requestId, r.requestId));
      if (parts.length > 0) {
        await tx
          .update(refund)
          .set({ status: "approved", approvedBy: x.actorUserId, adjustmentLineId: r.kind === "caution_deposit" ? (lines[0] ?? null) : null })
          .where(inArray(refund.refundId, [...own]));
      }
      await recordAudit(
        { userId: x.actorUserId, action: "fees.refund.approve", entityName: "refund_request", entityId: r.requestId, newValue: { amount: r.amount, closed: closedPaise / 100, lines } },
        tx,
      );
      // Nobody hands anything over: money for another year, or a deposit that only paid the bill.
      let transferPaymentId: number | null = null;
      const over = r.kind === "credit_transfer" || amountPaise === 0;
      if (over) transferPaymentId = await payTx(tx, r, invoiceId, { mode: CREDIT_TRANSFER_MODE, modeId: null, number: null, actorUserId: x.actorUserId, outbox });
      return { ...r, paid: over, transferPaymentId };
    },
    externalTx,
  );
  if (!externalTx) {
    await dispatchOutboxIds(outbox);
    await tell(done, "approved", x.actorUserId, done.paid ? "It is done." : "It can be paid now.");
  }
  return { enrollmentId: done.enrollmentId, paid: done.paid, transferPaymentId: done.transferPaymentId };
}

/** Refused, also after approving while nothing was paid: the bill becomes what it was. */
export async function refuseRefund(x: { requestId: number; note: string; actorUserId: number }, externalTx?: Tx): Promise<{ enrollmentId: number }> {
  const note = x.note.trim();
  if (note.length < 3) throw new RefundError("Write why.");
  if (note.length > 200) throw new RefundError("The reason is too long.");
  const r = await step(
    x.requestId,
    async (tx, r) => {
      if (r.status !== "asked" && r.status !== "approved") throw new RefundError(r.status === "paid" ? "This refund was already paid." : "This was already decided. Load the page again.");
      await endTx(tx, r, { status: "refused", note, actorUserId: x.actorUserId });
      return r;
    },
    externalTx,
  );
  if (!externalTx) await tell(r, "refused", x.actorUserId, note);
  return { enrollmentId: r.enrollmentId };
}

/** Taken back by whoever asked, while nobody decided. */
export async function withdrawRefund(x: { requestId: number; actorUserId: number }): Promise<{ enrollmentId: number }> {
  return step(x.requestId, async (tx, r) => {
    if (r.askedBy !== x.actorUserId) throw new RefundError("Only the person who asked can take it back.");
    if (r.status !== "asked") throw new RefundError("This was already decided. Load the page again.");
    await endTx(tx, r, { status: "withdrawn", note: null, actorUserId: x.actorUserId });
    return { enrollmentId: r.enrollmentId };
  });
}

async function endTx(tx: Tx, r: Request, x: { status: "refused" | "withdrawn"; note: string | null; actorUserId: number }) {
  const lines = Array.isArray(r.billLines) ? (r.billLines as number[]) : [];
  if (lines.length > 0) {
    await tx.update(invoiceLine).set({ isActive: 0 }).where(inArray(invoiceLine.lineId, lines));
    await rebalanceExistingEnrollmentScheduleTx(r.enrollmentId, tx);
  }
  await tx
    .update(refundRequest)
    .set({ status: x.status, decidedBy: x.actorUserId, decidedAt: now(), decisionNote: x.note })
    .where(eq(refundRequest.requestId, r.requestId));
  const parts = await loadParts(r.requestId, tx);
  if (parts.length > 0) {
    await tx.update(refund).set({ status: "rejected", approvedBy: x.actorUserId, decisionNote: x.note }).where(inArray(refund.refundId, parts.map((p) => p.refundId)));
  }
  await recordAudit(
    { userId: x.actorUserId, action: x.status === "refused" ? "fees.refund.refuse" : "fees.refund.withdraw", entityName: "refund_request", entityId: r.requestId, oldValue: { status: r.status }, newValue: { note: x.note, linesOff: lines } },
    tx,
  );
}

// ---- Paying ------------------------------------------------------------------------

export async function payRefund(
  x: { requestId: number; mode: string; number: string; actorUserId: number },
  externalTx?: Tx,
): Promise<{ enrollmentId: number; amount: number }> {
  const modes = await getMaster("payment_mode");
  const how = readPayout(x, modes.map((m) => m.code));
  if ("error" in how) throw new RefundError(how.error);
  const mode = modes.find((m) => m.code === how.mode)!;
  const today = todayCollegeIso();
  const outbox: number[] = [];
  const r = await step(
    x.requestId,
    async (tx, r, invoiceId) => {
      if (r.status === "paid") throw new RefundError("This refund was already paid. Load the page again.");
      if (r.status !== "approved") throw new RefundError("This refund is not approved.");
      // It goes in the cash book of whoever hands the money over; closing the day locks the person.
      if (await isDayClosedTx(x.actorUserId, today, tx)) throw new RefundError("You already closed your day. Pay it tomorrow, or let somebody else pay it.");
      if (r.kind !== "payment") {
        const fin = await syncInvoiceFinancialsTx(invoiceId, tx, today);
        const credit = creditBalancePaise(fin.netPayablePaise, fin.totalPaidPaise);
        if (toPaise(r.amount) > credit) {
          throw new RefundError(`A charge came on the bill since this was approved: only ${rupees(credit / 100)} still belongs to the student. Refuse it and ask again.`);
        }
      }
      await payTx(tx, r, invoiceId, { mode: mode.code, modeId: mode.valueId, number: how.number, actorUserId: x.actorUserId, outbox });
      return r;
    },
    externalTx,
  );
  if (!externalTx) {
    await dispatchOutboxIds(outbox);
    await tell(r, "paid", x.actorUserId, null, `${mode.label}${how.number ? ` ${how.number}` : ""}`);
  }
  return { enrollmentId: r.enrollmentId, amount: Number(r.amount) };
}

/** Writes the payments below zero, one per part, and for a move the payment of the other year. */
async function payTx(
  tx: Tx,
  r: Request,
  invoiceId: number,
  how: { mode: string; modeId: number | null; number: string | null; actorUserId: number; outbox: number[] },
): Promise<number | null> {
  const moves = r.kind === "credit_transfer";
  const today = todayCollegeIso();
  const at = now();
  const [who] = await tx.select({ staffId: staff.staffId }).from(staff).where(eq(staff.userId, how.actorUserId)).limit(1);
  const parts = await loadParts(r.requestId, tx);
  const amountPaise = toPaise(r.amount);

  const slots = await tx.select().from(feeInstallment).where(eq(feeInstallment.invoiceId, invoiceId)).orderBy(asc(feeInstallment.installmentNo));
  // The latest last date first, so that a refund does not make an old instalment overdue again.
  const off = deallocateRefundFromInstallments({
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
  for (const o of off) {
    await tx.update(feeInstallment).set({ paidAmount: (o.newPaidPaise / 100).toFixed(2), status: o.newStatus }).where(eq(feeInstallment.installmentId, o.installmentId));
  }

  const back: number[] = [];
  for (const p of parts) {
    const [ins] = await tx.insert(payment).values({
      invoiceId,
      installmentId: off[0]?.installmentId ?? null,
      amount: (-Number(p.amount)).toFixed(2),
      mode: how.mode,
      modeId: how.modeId,
      transactionRef: how.number ?? refundNo(r.requestId),
      paidOn: at,
      receivedBy: who?.staffId ?? null,
      receivedByUserId: how.actorUserId,
      gatewayStatus: moves ? "credit_transfer" : "refund_reversal",
      idempotencyKey: `refund_rev_${p.refundId}`,
      isReversal: 1,
      reversedPaymentId: p.paymentId,
      notes: `${refundNo(r.requestId)}: ${r.reason}`.slice(0, 255),
    });
    back.push(Number(ins.insertId));
    await saveRefundHeads(tx, { paymentId: Number(ins.insertId), invoiceId, amountPaise: toPaise(p.amount) });
  }
  if (parts.length > 0) await rebalanceExistingEnrollmentScheduleTx(r.enrollmentId, tx);

  let transferPaymentId: number | null = null;
  if (moves) {
    const target = r.targetEnrollmentId ? await primaryInvoice(r.targetEnrollmentId, tx) : null;
    if (!target) throw new RefundError("The other year has no bill.");
    const [from] = await tx.select({ no: invoice.invoiceNo }).from(invoice).where(eq(invoice.invoiceId, invoiceId)).limit(1);
    const paid = await recordFeePayment(
      {
        invoiceId: target.invoiceId,
        amountRupees: Number(r.amount),
        modeCodeOrId: CREDIT_TRANSFER_MODE,
        transactionRef: `FROM ${from.no}`,
        idempotencyKey: `credit_transfer_${r.requestId}`,
        actorUserId: how.actorUserId,
        notes: `${refundNo(r.requestId)}: ${r.reason}`.slice(0, 255),
      },
      tx,
    );
    transferPaymentId = paid.paymentId;
    how.outbox.push(...paid.outboxIds);
  }

  for (const [i, p] of parts.entries()) {
    await tx
      .update(refund)
      .set({ status: "processed", modeId: how.modeId, transactionRef: how.number, reversalPaymentId: back[i], transferPaymentId, processedOn: today })
      .where(eq(refund.refundId, p.refundId));
  }
  await tx
    .update(refundRequest)
    .set({ status: "paid", modeId: how.modeId, transactionRef: how.number, paidBy: how.actorUserId, paidAt: at })
    .where(eq(refundRequest.requestId, r.requestId));
  await syncInvoiceFinancialsTx(invoiceId, tx, today);
  await recordAudit(
    { userId: how.actorUserId, action: "fees.refund.pay", entityName: "refund_request", entityId: r.requestId, newValue: { amount: r.amount, mode: how.mode, number: how.number, payments: back, transferPaymentId } },
    tx,
  );
  const [to] = await tx
    .select({ email: student.email, name: student.name, college: sql<string>`(SELECT name FROM institution ORDER BY institution_id LIMIT 1)` })
    .from(enrollment)
    .innerJoin(student, eq(enrollment.studentId, student.studentId))
    .where(eq(enrollment.enrollmentId, r.enrollmentId))
    .limit(1);
  if (!moves && amountPaise > 0 && to?.email?.trim()) {
    const label = paymentModeLabel(how.mode, (await getMaster("payment_mode")).find((m) => m.code === how.mode)?.label ?? null);
    const id = await queueMessage(
      {
        channel: "email",
        toAddress: to.email,
        subject: `${to.college}: ${rupees(Number(r.amount))} given back`,
        body: `Dear ${to.name},\n\n${rupees(Number(r.amount))} was given back to you by ${label}${how.number ? `, number ${how.number}` : ""}.\n\nReason: ${r.reason}\nRefund no.: ${refundNo(r.requestId)}\n\nIf you did not get it, please ask at the college office.`,
        relatedEntity: "refund_request",
        relatedId: r.requestId,
      },
      tx,
    );
    if (id) how.outbox.push(id);
  }
  return transferPaymentId;
}

/** Bell messages: to whoever asked, and to the student once the money is there. A lost one never undoes the step. */
async function tell(r: Request, what: "approved" | "refused" | "paid", actorUserId: number, body: string | null, how?: string) {
  try {
    const [s] = await db
      .select({ name: student.name, userId: student.userId })
      .from(enrollment)
      .innerJoin(student, eq(enrollment.studentId, student.studentId))
      .where(eq(enrollment.enrollmentId, r.enrollmentId))
      .limit(1);
    const amount = rupees(Number(r.amount));
    if (r.askedBy !== actorUserId) {
      await sendUpdate([r.askedBy], { kind: `refund.${what}`, title: Number(r.amount) > 0 ? `Refund ${what}: ${amount} for ${s.name}` : `Caution deposit of ${s.name}: ${what}`, body, link: `${REFUNDS_PATH}/${r.requestId}` });
    }
    if (what === "paid") await sendUpdate([s.userId], { kind: "refund.paid", title: `${amount} was given back to you`, body: `${how}. ${r.reason}`, link: "/fees/my" });
  } catch (e) {
    console.error("[fees] telling about a refund:", e);
  }
}

// ---- The list ----------------------------------------------------------------------

const asker = alias(userAccount, "asker");
const askerStaff = alias(staff, "asker_staff");
const decider = alias(userAccount, "decider");
const deciderStaff = alias(staff, "decider_staff");
const payer = alias(userAccount, "payer");
const payerStaff = alias(staff, "payer_staff");

function conditions(f: RefundFilter): SQL | undefined {
  const words = `%${f.q.replace(/[\\%_]/g, "\\$&")}%`;
  const no = /^(?:RF-?)?0*(\d{1,9})$/i.exec(f.q)?.[1];
  return and(
    f.q
      ? or(...[student.name, student.admissionNo, rollNoShown, refundRequest.transactionRef].map((c) => like(c, words)), no ? eq(refundRequest.requestId, Number(no)) : undefined)
      : undefined,
    f.status ? eq(refundRequest.status, f.status) : undefined,
    f.kind ? eq(refundRequest.kind, f.kind) : undefined,
    f.from ? gte(refundRequest.askedAt, `${f.from} 00:00:00`) : undefined,
    f.to ? lt(refundRequest.askedAt, `${addDaysIsoUtc(f.to, 1)} 00:00:00`) : undefined,
  );
}

export async function countRefunds(f: RefundFilter): Promise<number> {
  const [row] = await orNone(
    db
      .select({ n: sql<string>`COUNT(*)` })
      .from(refundRequest)
      .innerJoin(enrollment, eq(refundRequest.enrollmentId, enrollment.enrollmentId))
      .innerJoin(student, eq(enrollment.studentId, student.studentId))
      .where(conditions(f)),
    [{ n: "0" }],
  );
  return Number(row.n);
}

const rowsQuery = () =>
  db
    .select({
      requestId: refundRequest.requestId,
      enrollmentId: refundRequest.enrollmentId,
      name: student.name,
      admissionNo: student.admissionNo,
      rollNo: rollNoShown,
      programmeName: programme.name,
      yearNo: enrollment.yearNo,
      kind: refundRequest.kind,
      amount: refundRequest.amount,
      reason: refundRequest.reason,
      studentLeft: refundRequest.studentLeft,
      status: refundRequest.status,
      askedAt: refundRequest.askedAt,
      askedBy: sql<string | null>`COALESCE(${askerStaff.name}, ${asker.username})`,
      decidedAt: refundRequest.decidedAt,
      decidedBy: sql<string | null>`COALESCE(${deciderStaff.name}, ${decider.username})`,
      decisionNote: refundRequest.decisionNote,
      paidAt: refundRequest.paidAt,
      paidBy: sql<string | null>`COALESCE(${payerStaff.name}, ${payer.username})`,
      mode: masterValue.label,
      number: refundRequest.transactionRef,
      askedById: refundRequest.askedBy,
      deposit: refundRequest.deposit,
      targetEnrollmentId: refundRequest.targetEnrollmentId,
      ayLabel: academicYear.label,
      studentStatus: student.status,
    })
    .from(refundRequest)
    .innerJoin(enrollment, eq(refundRequest.enrollmentId, enrollment.enrollmentId))
    .innerJoin(student, eq(enrollment.studentId, student.studentId))
    .innerJoin(batch, eq(enrollment.batchId, batch.batchId))
    .innerJoin(programme, eq(batch.programmeId, programme.programmeId))
    .innerJoin(academicYear, eq(enrollment.ayId, academicYear.ayId))
    .leftJoin(masterValue, eq(refundRequest.modeId, masterValue.valueId))
    .leftJoin(asker, eq(refundRequest.askedBy, asker.userId))
    .leftJoin(askerStaff, eq(askerStaff.userId, asker.userId))
    .leftJoin(decider, eq(refundRequest.decidedBy, decider.userId))
    .leftJoin(deciderStaff, eq(deciderStaff.userId, decider.userId))
    .leftJoin(payer, eq(refundRequest.paidBy, payer.userId))
    .leftJoin(payerStaff, eq(payerStaff.userId, payer.userId))
    .$dynamic();

type Raw = Awaited<ReturnType<typeof rowsQuery>>[number];
const toRow = (r: Raw): RefundRow => ({
  requestId: r.requestId,
  enrollmentId: r.enrollmentId,
  name: r.name,
  admissionNo: r.admissionNo,
  rollNo: r.rollNo,
  programmeName: r.programmeName,
  yearNo: r.yearNo,
  kind: r.kind,
  amount: Number(r.amount),
  reason: r.reason,
  studentLeft: r.studentLeft === 1,
  status: r.status,
  askedOn: r.askedAt.slice(0, 10),
  askedBy: r.askedBy,
  decidedOn: r.decidedAt?.slice(0, 10) ?? null,
  decidedBy: r.decidedBy,
  decisionNote: r.decisionNote,
  paidOn: r.paidAt?.slice(0, 10) ?? null,
  paidBy: r.paidBy,
  mode: r.mode,
  number: r.number,
});

/** Those that wait for somebody first, then the newest. Without a `page`, all of them. */
export async function listRefunds(f: RefundFilter, page?: { size: number; skip: number }): Promise<RefundRow[]> {
  const q = rowsQuery()
    .where(conditions(f))
    .orderBy(sql`FIELD(${refundRequest.status}, 'approved', 'asked') DESC`, desc(refundRequest.requestId));
  return (await orNone<Raw[]>(page ? q.limit(page.size).offset(page.skip) : q, [])).map(toRow);
}

export type RefundTotals = { asked: number; approved: number; approvedAmount: number; year: string | null; paid: number };

/** What waits, and the money given back in the running session. */
export async function sumRefunds(): Promise<RefundTotals> {
  const [year] = await db.select({ label: academicYear.label, from: academicYear.startDate, to: academicYear.endDate }).from(academicYear).where(eq(academicYear.isCurrent, 1)).limit(1);
  const inYear = year?.from && year.to ? sql`${refundRequest.paidAt} >= ${`${year.from} 00:00:00`} AND ${refundRequest.paidAt} < ${`${addDaysIsoUtc(year.to, 1)} 00:00:00`}` : sql`TRUE`;
  const [row] = await orNone(
    db
      .select({
        asked: sql<string>`COALESCE(SUM(${refundRequest.status} = 'asked'), 0)`,
        approved: sql<string>`COALESCE(SUM(${refundRequest.status} = 'approved'), 0)`,
        approvedAmount: sql<string>`COALESCE(SUM(IF(${refundRequest.status} = 'approved', ${refundRequest.amount}, 0)), 0)`,
        paid: sql<string>`COALESCE(SUM(IF(${refundRequest.status} = 'paid' AND ${refundRequest.kind} <> 'credit_transfer' AND ${inYear}, ${refundRequest.amount}, 0)), 0)`,
      })
      .from(refundRequest),
    [{ asked: "0", approved: "0", approvedAmount: "0", paid: "0" }],
  );
  return { asked: Number(row.asked), approved: Number(row.approved), approvedAmount: Number(row.approvedAmount), year: year?.label ?? null, paid: Number(row.paid) };
}

/** What waits for this person: refunds they may approve (never their own), and refunds to hand over. */
export async function countMyRefunds(x: { userId: number; approves: boolean; pays: boolean }): Promise<{ approve: number; pay: number }> {
  if (!x.approves && !x.pays) return { approve: 0, pay: 0 };
  const [row] = await orNone(
    db
      .select({
        approve: sql<string>`COALESCE(SUM(${refundRequest.status} = 'asked' AND NOT (${refundRequest.askedBy} <=> ${x.userId})), 0)`,
        pay: sql<string>`COALESCE(SUM(${refundRequest.status} = 'approved'), 0)`,
      })
      .from(refundRequest)
      .where(inArray(refundRequest.status, ["asked", "approved"])),
    [{ approve: "0", pay: "0" }],
  );
  return { approve: x.approves ? Number(row.approve) : 0, pay: x.pays ? Number(row.pay) : 0 };
}

export const hasRefundSteps = () => orNone(db.select({ id: refundRequest.requestId }).from(refundRequest).limit(1).then(() => true), false);

// ---- One refund --------------------------------------------------------------------

export type RefundDetail = RefundRow & {
  askedById: number | null;
  ayLabel: string;
  askedAt: string;
  decidedAt: string | null;
  paidAt: string | null;
  deposit: number | null;
  /** The receipts the money comes from. */
  receipts: Array<{ receiptId: number | null; receiptNo: string | null; amount: number }>;
  target: { enrollmentId: number; label: string } | null;
  /** While it is not over: the bill now and after it. */
  bill: { total: number; paid: number; left: number; leftAfter: number; closed: number } | null;
  institution: { name: string; address: string | null; phone: string | null; email: string | null; councilRegNo: string | null; logoUrl: string | null; website: string | null; universityAffiliation: string | null } | null;
};

export async function getRefund(requestId: number): Promise<RefundDetail | null> {
  const [raw] = await orNone<Raw[]>(rowsQuery().where(eq(refundRequest.requestId, requestId)).limit(1), []);
  if (!raw) return null;
  const row = toRow(raw);
  const [receipts, [target], inv, [inst]] = await Promise.all([
    db
      .select({ refundId: refund.refundId, receiptId: receipt.receiptId, receiptNo: receipt.receiptNo, amount: refund.amount })
      .from(refundRequestPart)
      .innerJoin(refund, eq(refundRequestPart.refundId, refund.refundId))
      .leftJoin(receipt, eq(receipt.paymentId, refund.paymentId))
      .where(eq(refundRequestPart.requestId, requestId))
      .orderBy(asc(refund.refundId)),
    raw.targetEnrollmentId
      ? db
          .select({ enrollmentId: enrollment.enrollmentId, yearNo: enrollment.yearNo, ayLabel: academicYear.label })
          .from(enrollment)
          .innerJoin(academicYear, eq(enrollment.ayId, academicYear.ayId))
          .where(eq(enrollment.enrollmentId, raw.targetEnrollmentId))
          .limit(1)
      : [],
    primaryInvoice(row.enrollmentId, db),
    db.select().from(institution).orderBy(asc(institution.institutionId)).limit(1),
  ]);

  let bill: RefundDetail["bill"] = null;
  if (inv && (row.status === "asked" || row.status === "approved")) {
    const [dues, { refunds }] = await Promise.all([getDues(row.enrollmentId), invoiceRefundsAndPayments(inv.invoiceId, db)]);
    const own = new Set(receipts.map((r) => r.refundId));
    const p = (n: number) => Math.round(n * 100);
    const now: BillNow = {
      netPaise: p(dues.netTotal),
      paidPaise: p(dues.totalPaid),
      // Another refund that only waits may be refused, so it says nothing about this one yet.
      otherOpenPaise: refunds.filter((r) => r.status === "approved" && !own.has(r.refundId)).reduce((n, r) => n + r.amountPaise, 0),
    };
    // Approving already changed the bill.
    const still = row.status === "asked" ? { depositPaise: p(Number(raw.deposit ?? 0)), studentLeft: row.studentLeft } : { depositPaise: 0, studentLeft: false };
    const after = afterRefundPaise(now, { kind: row.kind, amountPaise: p(row.amount), ...still });
    bill = { total: dues.netTotal, paid: dues.totalPaid, left: dues.totalDue, leftAfter: after.leftPaise / 100, closed: after.closedPaise / 100 };
  }
  return {
    ...row,
    askedById: raw.askedById,
    ayLabel: raw.ayLabel,
    askedAt: raw.askedAt,
    decidedAt: raw.decidedAt,
    paidAt: raw.paidAt,
    deposit: raw.deposit === null ? null : Number(raw.deposit),
    receipts: receipts.map((r) => ({ receiptId: r.receiptId, receiptNo: r.receiptNo, amount: Number(r.amount) })),
    target: target ? { enrollmentId: target.enrollmentId, label: `${yearLabel(target.yearNo)}, ${target.ayLabel}` } : null,
    bill,
    institution: inst ?? null,
  };
}
