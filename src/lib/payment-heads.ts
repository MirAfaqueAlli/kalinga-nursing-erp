/** Saves which fees a payment paid for, with the payment. Without change 80 nothing is saved. */
import { and, eq, ne } from "drizzle-orm";

import type { Tx } from "@/db";
import { feeHead, invoiceLine, payment, paymentHead } from "@/db/schema";
import { isMissingTable } from "@/lib/db-errors";
import { paiseToRupees, toSignedPaise } from "@/lib/fee-calc";
import { bucketOfLine, chargedPerBucket, splitPayment, splitRefund, type HeadPart } from "@/lib/fee-report-rules";

type Bill = { charged: Map<string, number>; paid: Map<string, number>; deposits: Set<string> };

async function save(tx: Tx, paymentId: number, invoiceId: number, split: (bill: Bill) => Promise<HeadPart[]> | HeadPart[]) {
  try {
    const before = await tx
      .select({ bucket: paymentHead.bucket, amount: paymentHead.amount })
      .from(paymentHead)
      .innerJoin(payment, eq(paymentHead.paymentId, payment.paymentId))
      .where(and(eq(payment.invoiceId, invoiceId), ne(payment.paymentId, paymentId)));
    const lines = (
      await tx
        .select({ headId: invoiceLine.headId, source: invoiceLine.source, amount: invoiceLine.amount, back: feeHead.isRefundable })
        .from(invoiceLine)
        .leftJoin(feeHead, eq(invoiceLine.headId, feeHead.headId))
        .where(and(eq(invoiceLine.invoiceId, invoiceId), eq(invoiceLine.isActive, 1)))
    ).map((l) => ({ ...l, amountPaise: toSignedPaise(l.amount) }));
    const paid = new Map<string, number>();
    for (const b of before) paid.set(b.bucket, (paid.get(b.bucket) ?? 0) + toSignedPaise(b.amount));
    const parts = await split({
      charged: chargedPerBucket(lines),
      paid,
      deposits: new Set(lines.flatMap((l) => (l.back === 1 ? [bucketOfLine(l) ?? ""] : []))),
    });
    if (parts.length === 0) return;
    await tx.insert(paymentHead).values(parts.map((p) => ({ paymentId, bucket: p.bucket, amount: paiseToRupees(p.paise).toFixed(2) })));
  } catch (e) {
    if (!isMissingTable(e)) throw e;
  }
}

/** Money that came in. `charges`: charges with a last date of their own. */
export const savePaymentHeads = (
  tx: Tx,
  x: { paymentId: number; invoiceId: number; amountPaise: number; charges: ReadonlyArray<{ bucket: string; paidPaise: number; leftPaise: number }> },
) => save(tx, x.paymentId, x.invoiceId, (bill) => splitPayment({ amountPaise: x.amountPaise, charged: bill.charged, paid: bill.paid, charges: x.charges }));

/** Money given back, or moved to another year. `amountPaise` is above zero. */
export const saveRefundHeads = (tx: Tx, x: { paymentId: number; invoiceId: number; amountPaise: number }) =>
  save(tx, x.paymentId, x.invoiceId, (bill) => splitRefund({ amountPaise: x.amountPaise, ...bill }));

/** A cancelled receipt or a cheque that came back: exactly what that payment had paid for. */
export const saveVoidHeads = (tx: Tx, x: { paymentId: number; invoiceId: number; amountPaise: number; voidedPaymentId: number }) =>
  save(tx, x.paymentId, x.invoiceId, async (bill) => {
    const was = await tx
      .select({ bucket: paymentHead.bucket, amount: paymentHead.amount })
      .from(paymentHead)
      .where(eq(paymentHead.paymentId, x.voidedPaymentId));
    return was.length > 0
      ? was.map((w) => ({ bucket: w.bucket, paise: -toSignedPaise(w.amount) }))
      : splitRefund({ amountPaise: x.amountPaise, ...bill });
  });
