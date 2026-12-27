import { config } from "dotenv";

config({ path: ".env.local" });

import assert from "node:assert/strict";

/**
 * Live check for the daily late-fee accrual (database/50_late_fee_accrual.sql).
 * Picks a real invoice with an unpaid installment, runs everything inside ONE transaction
 * as of a date 40 days after that installment's due date, and rolls it all back at the end:
 * nothing is left in the database.
 *
 *   npx tsx src/scripts/verify-late-fees.ts
 */
class Rollback extends Error {}

function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

async function main() {
  const { db, pool } = await import("../db");
  const { feeInstallment, invoice, invoiceLine, lateFeeRule, userAccount } = await import("../db/schema");
  const { and, asc, eq, sql } = await import("drizzle-orm");
  const { accrueLateFinesTx, recordFeePayment, syncInvoiceFinancialsTx, waiveOutstandingLateFinesTx } =
    await import("../lib/billing");
  const { toPaise } = await import("../lib/fee-calc");

  try {
    const [col] = (await pool.query(
      "SELECT COUNT(*) AS n FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'fee_installment' AND column_name = 'fine_billed'",
    )) as unknown as [Array<{ n: number }>];
    assert.equal(Number(col[0].n), 1, "Apply database/50_late_fee_accrual.sql first");

    const [target] = await db
      .select()
      .from(feeInstallment)
      .where(
        and(
          sql`${feeInstallment.status} NOT IN ('paid','waived')`,
          sql`${feeInstallment.amount} > ${feeInstallment.paidAmount}`,
        ),
      )
      .orderBy(asc(feeInstallment.dueDate))
      .limit(1);
    if (!target) {
      console.log("SKIPPED: no invoice with an unpaid installment to test against.");
      return;
    }
    const asOf = addDays(target.dueDate, 40);
    console.log(`Invoice ${target.invoiceId}, installment #${target.installmentNo} due ${target.dueDate}; as of ${asOf}`);

    await db
      .transaction(async (tx) => {
        await tx.execute(sql`SELECT invoice_id FROM invoice WHERE invoice_id = ${target.invoiceId} FOR UPDATE`);

        // A rule of its own, entered long ago by somebody.
        const [someone] = await tx.select({ userId: userAccount.userId }).from(userAccount).limit(1);
        await tx.insert(lateFeeRule).values({ afterDays: 15, finePerDay: "10.00", maxFine: "500.00", createdBy: someone.userId, createdAt: "2020-01-01 00:00:00" });

        // 1. Accrual posts a fine, one running line per installment.
        const first = await accrueLateFinesTx(target.invoiceId, asOf, tx);
        assert.ok(first.addedPaise > 0, "a fine is posted 40 days after the due date");
        await syncInvoiceFinancialsTx(target.invoiceId, tx, asOf);
        const [inst1] = await tx.select().from(feeInstallment).where(eq(feeInstallment.installmentId, target.installmentId));
        const itemForTarget = first.items.find((i) => i.installmentId === target.installmentId);
        assert.ok(itemForTarget, "the oldest unpaid installment is fined");
        assert.equal(toPaise(inst1.fineBilled), itemForTarget.addedPaise, "fine_billed records the fine");
        assert.equal(toPaise(inst1.amount), toPaise(target.amount) + itemForTarget.addedPaise, "installment amount includes the fine");
        const [inv1] = await tx.select().from(invoice).where(eq(invoice.invoiceId, target.invoiceId));
        assert.equal(toPaise(inv1.fineAmount), first.addedPaise, "invoice.fine_amount equals the fines posted");
        console.log(`  ✔ accrued ₹${first.addedPaise / 100} (invoice fine_amount ₹${inv1.fineAmount})`);

        // 2. Same day again: nothing more.
        const again = await accrueLateFinesTx(target.invoiceId, asOf, tx);
        assert.equal(again.addedPaise, 0, "a second run on the same day adds nothing");
        console.log("  ✔ second run the same day adds nothing");

        // 3. Five days later the running line grows (unless already at the cap).
        const later = await accrueLateFinesTx(target.invoiceId, addDays(asOf, 5), tx);
        const lines = await tx
          .select()
          .from(invoiceLine)
          .where(and(eq(invoiceLine.invoiceId, target.invoiceId), eq(invoiceLine.source, "late_fine"), eq(invoiceLine.referenceId, target.installmentId)));
        assert.equal(lines.filter((l) => toPaise(l.amount) > 0).length, 1, "one running fine line per installment");
        console.log(`  ✔ five days later +₹${later.addedPaise / 100}; still one fine line per installment`);
        await syncInvoiceFinancialsTx(target.invoiceId, tx, addDays(asOf, 5));

        // 4. Waiver removes the posted, unpaid fine and it is not charged again.
        const waived = await waiveOutstandingLateFinesTx(
          { invoiceId: target.invoiceId, reason: "verify script", actorUserId: null, asOfDateIso: addDays(asOf, 5) },
          tx,
        );
        assert.equal(waived.waivedPaise, first.addedPaise + later.addedPaise, "waiver covers all posted fine");
        await syncInvoiceFinancialsTx(target.invoiceId, tx, addDays(asOf, 5));
        const [inv2] = await tx.select().from(invoice).where(eq(invoice.invoiceId, target.invoiceId));
        assert.equal(toPaise(inv2.fineAmount), 0, "net fine is zero after the waiver");
        const [inst2] = await tx.select().from(feeInstallment).where(eq(feeInstallment.installmentId, target.installmentId));
        assert.equal(toPaise(inst2.amount), toPaise(target.amount), "installment back to its original amount");
        const afterWaiver = await accrueLateFinesTx(target.invoiceId, addDays(asOf, 5), tx);
        assert.equal(afterWaiver.addedPaise, 0, "a waived fine is not charged again the same day");
        console.log(`  ✔ waived ₹${waived.waivedPaise / 100}; net fine 0; not re-charged`);

        // 5. Counter payment of the installment's balance clears it.
        const balance = (toPaise(inst2.amount) - toPaise(inst2.paidAmount)) / 100;
        const pay = await recordFeePayment(
          { invoiceId: target.invoiceId, amountRupees: balance, modeCodeOrId: "cash", installmentId: target.installmentId, paidOnIso: addDays(asOf, 5), actorUserId: null },
          tx,
        );
        const [inst3] = await tx.select().from(feeInstallment).where(eq(feeInstallment.installmentId, target.installmentId));
        assert.equal(inst3.status, "paid", "installment paid after collecting its balance");
        assert.equal(pay.appliedFineAmount, 0, "no extra fine at the counter once the job has run");
        console.log(`  ✔ counter payment ₹${balance} → receipt ${pay.receiptNo} (rolled back), installment paid`);

        throw new Rollback();
      })
      .catch((e) => {
        if (!(e instanceof Rollback)) throw e;
      });

    console.log("LATE FEE ACCRUAL LIVE CHECK PASSED (all changes rolled back)");
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error("LATE FEE ACCRUAL LIVE CHECK FAILED:", error);
  process.exit(1);
});
