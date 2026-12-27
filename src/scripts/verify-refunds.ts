import { config } from "dotenv";

config({ path: ".env.local" });

import assert from "node:assert/strict";

/**
 * Live check for refunds: asked, approved by somebody else, paid (database/76_refund_steps.sql).
 * On the first real invoice, inside ONE transaction that is rolled back at the end:
 *   1. a concession bigger than the dues creates a ₹5,000 credit;
 *   2. an excess refund above the credit is refused; ₹5,000 is requested and processed,
 *      and every installment stays settled (the old path left them unpaid again);
 *   3. a caution deposit charged and paid is released and refunded.
 * Nothing is left in the database.
 *
 *   npx tsx src/scripts/verify-refunds.ts
 */
class Rollback extends Error {}

async function main() {
  const { db, pool } = await import("../db");
  const { feeHead, feeInstallment, invoice, refund, userAccount } = await import("../db/schema");
  const { asc, eq } = await import("drizzle-orm");
  const billing = await import("../lib/billing");
  const { approveRefund, askRefund, payRefund, refuseRefund } = await import("../lib/refunds");
  const { creditBalancePaise } = await import("../lib/refund-rules");
  const { toPaise } = await import("../lib/fee-calc");
  const { todayCollegeIso } = await import("../lib/fees");

  try {
    const [col] = (await pool.query(
      "SELECT COUNT(*) AS n FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'refund_request' AND column_name = 'kind'",
    )) as unknown as [Array<{ n: number }>];
    assert.equal(Number(col[0].n), 1, "Apply database/76_refund_steps.sql first");

    const [inv] = await db.select().from(invoice).orderBy(asc(invoice.invoiceId)).limit(1);
    if (!inv) {
      console.log("SKIPPED: no invoice to test against.");
      return;
    }
    const [asker, other] = await db.select({ userId: userAccount.userId }).from(userAccount).orderBy(asc(userAccount.userId)).limit(2);
    const today = todayCollegeIso();
    const enrollmentId = inv.enrollmentId;

    await db
      .transaction(async (tx) => {
        const fin = () => billing.syncInvoiceFinancialsTx(inv.invoiceId, tx, today);
        const unpaidOnInstallments = async () =>
          (await tx.select().from(feeInstallment).where(eq(feeInstallment.invoiceId, inv.invoiceId))).reduce(
            (s, i) => s + Math.max(0, toPaise(i.amount) - toPaise(i.paidAmount)),
            0,
          );

        // 1. Credit of ₹5,000 from a concession larger than what is due.
        const start = await fin();
        assert.ok(start.totalPaidPaise > 0, "the invoice needs at least one payment");
        const duePaise = Math.max(0, start.netPayablePaise - start.totalPaidPaise);
        await billing.addStudentConcessionTx(
          { enrollmentId, amountRupees: (duePaise + 500000) / 100, reason: "verify script concession", actorUserId: asker.userId },
          tx,
        );
        const afterConcession = await fin();
        assert.equal(creditBalancePaise(afterConcession.netPayablePaise, afterConcession.totalPaidPaise), 500000);
        console.log(`Invoice ${inv.invoiceNo}: ₹${duePaise / 100} was due; concession leaves ₹5,000 credit`);

        // 2. Excess refund.
        const excess = (amountPaise: number) => askRefund({ enrollmentId, kind: "excess", amountPaise, reason: "verify excess", actorUserId: asker.userId }, tx);
        const payOut = async (requestId: number) => {
          await assert.rejects(approveRefund({ requestId, actorUserId: asker.userId }, tx), /somebody else/);
          await assert.rejects(payRefund({ requestId, mode: "neft", number: "VERIFY-UTR", actorUserId: asker.userId }, tx), /not approved/);
          await approveRefund({ requestId, actorUserId: other.userId }, tx);
          await payRefund({ requestId, mode: "neft", number: "VERIFY-UTR", actorUserId: asker.userId }, tx);
        };
        await assert.rejects(excess(500001), /Only ₹5,000 was paid too much/);
        const first = await excess(500000);
        await assert.rejects(excess(100), /Nothing was paid too much/);
        await refuseRefund({ requestId: first.requestId, note: "verify", actorUserId: other.userId }, tx);
        const { requestId } = await excess(500000);
        console.log("  ✔ more than the credit refused; ₹5,000 asked, refused and asked again");
        await payOut(requestId);
        const afterRefund = await fin();
        assert.equal(creditBalancePaise(afterRefund.netPayablePaise, afterRefund.totalPaidPaise), 0);
        assert.equal(afterRefund.totalPaidPaise, afterConcession.totalPaidPaise - 500000);
        assert.equal(await unpaidOnInstallments(), 0, "installments stay settled after an excess refund");
        assert.equal(afterRefund.status, "paid");
        console.log("  ✔ processed: credit 0, invoice paid, no installment shows as unpaid");

        // 3. Caution deposit charged, paid, released and refunded.
        const [cautionHead] = await tx.select().from(feeHead).where(eq(feeHead.isRefundable, 1)).limit(1);
        if (!cautionHead) {
          console.log("  – no refundable fee head; caution deposit check skipped");
        } else {
          await billing.createInvoiceLine(
            { enrollmentId, headId: cautionHead.headId, description: "Caution deposit (verify)", amount: 2000, source: "extra_charge", actorUserId: asker.userId },
            tx,
          );
          await billing.recordFeePayment({ invoiceId: inv.invoiceId, amountRupees: 2000, modeCodeOrId: "cash", actorUserId: asker.userId }, tx);
          const deposit = () => askRefund({ enrollmentId, kind: "caution_deposit", reason: "verify course completed", actorUserId: asker.userId }, tx);
          const rel = await deposit();
          assert.ok(rel.amountPaise >= 200000, "nothing is due, so at least the whole ₹2,000 goes back");
          await assert.rejects(deposit(), /already asked back/);
          await payOut(rel.requestId);
          const rows = await tx.select().from(refund).where(eq(refund.kind, "caution_deposit"));
          assert.ok(rows.length > 0 && rows.every((r) => r.status === "processed"));
          const end = await fin();
          assert.equal(creditBalancePaise(end.netPayablePaise, end.totalPaidPaise), 0);
          assert.equal(await unpaidOnInstallments(), 0);
          await assert.rejects(deposit(), /No caution deposit/);
          console.log(`  ✔ ${cautionHead.name}: ₹${rel.amountPaise / 100} given back; not twice`);
        }

        throw new Rollback();
      })
      .catch((e) => {
        if (!(e instanceof Rollback)) throw e;
      });

    console.log("REFUNDS LIVE CHECK PASSED (all changes rolled back)");
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error("REFUNDS LIVE CHECK FAILED:", error);
  process.exit(1);
});
