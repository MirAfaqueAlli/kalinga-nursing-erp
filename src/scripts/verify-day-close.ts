import { config } from "dotenv";

config({ path: ".env.local" });

import assert from "node:assert/strict";

/**
 * Live check of Day Close (needs database changes up to 79) and of online settlements.
 * On the first real invoice, inside ONE transaction that is rolled back at the end:
 *   1. cash is in the book of the day it was typed, whatever its date;
 *   2. days are closed in order, a wrong count needs a reason, and nothing is taken after closing;
 *   3. an online payment on that day still goes through;
 *   4. cash goes to the bank; only somebody else opens the day, and the first count stays;
 *   5. a settlement CSV matches the online payment and flags an unknown one.
 * Nothing is left in the database.
 *
 *   npx tsx src/scripts/verify-day-close.ts
 */
class Rollback extends Error {}

async function main() {
  const { db, pool } = await import("../db");
  const { invoice, userAccount, gatewaySettlementLine } = await import("../db/schema");
  const { asc, eq } = await import("drizzle-orm");
  const billing = await import("../lib/billing");
  const dayClose = await import("../lib/day-close");
  const { recordSettlement } = await import("../lib/settlements");
  const { todayCollegeIso } = await import("../lib/fees");
  const { addDaysIsoUtc } = await import("../lib/fee-calc");

  try {
    const [tbl] = (await pool.query(
      "SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name IN ('cash_day_close','cash_day_count','cash_deposit','gateway_settlement','gateway_settlement_line')",
    )) as unknown as [Array<{ n: number }>];
    assert.equal(Number(tbl[0].n), 5, "Apply database/79_day_close.sql first");

    const [inv] = await db.select().from(invoice).orderBy(asc(invoice.invoiceId)).limit(1);
    if (!inv) {
      console.log("SKIPPED: no invoice to test against.");
      return;
    }
    const [admin, second] = await db.select({ userId: userAccount.userId }).from(userAccount).orderBy(asc(userAccount.userId)).limit(2);
    const actor = admin.userId;
    const today = todayCollegeIso();
    const tag = `verify-${Date.now()}`;

    await db
      .transaction(async (tx) => {
        const me = { userId: actor, helps: true };
        const other = { userId: second.userId, helps: true };
        const pay = (amountRupees: number, key: string, more: object = {}) =>
          billing.recordFeePayment(
            { invoiceId: inv.invoiceId, amountRupees, modeCodeOrId: "cash", actorUserId: actor, paidOnIso: today, idempotencyKey: `${tag}-${key}`, ...more },
            tx,
          );
        const refused = (run: Promise<unknown>, why: RegExp) =>
          assert.rejects(run, (e: unknown) => e instanceof dayClose.DayCloseError && why.test(e.message));
        const book = async () => (await dayClose.loadCashBooks(actor, tx))[0];
        /** Rupees in ₹500, ₹100 and ₹1. */
        const notes = (paise: number) => {
          assert.equal(paise % 100, 0, "this check assumes whole rupees");
          let r = Math.round(paise / 100);
          const out: Record<string, number> = {};
          for (const d of [500, 100, 1]) {
            out[String(d)] = Math.floor(r / d);
            r %= d;
          }
          return out;
        };
        const close = async (day: string, paise: number, reason = "") => dayClose.closeCashDay({ userId: actor, day, notes: notes(paise), reason, actor: me }, tx);

        // 1. Cash dated two days ago is in the book of today, when it was typed.
        const before = (await book()).inHandPaise;
        const cash = await pay(100, "cash1", { paidOnIso: addDaysIsoUtc(today, -2) });
        assert.equal((await book()).inHandPaise, before + 10000);
        assert.equal((await book()).open.at(-1)?.day, today);
        console.log(`Invoice ${inv.invoiceNo}: ₹100 cash taken (receipt ${cash.receiptNo}), in the book of today`);

        // 2. Days are closed in order; a wrong count needs a reason.
        while ((await book()).open[0].day < today) {
          const b = await book();
          await refused(close(today, b.inHandPaise), /first/);
          await close(b.open[0].day, b.inHandPaise);
        }
        const all = (await book()).inHandPaise;
        await refused(close(today, all - 10000), /₹100 short/);
        assert.equal((await close(today, all - 10000, "one note missing")).difference, -100);
        await refused(close(today, all), /already closed/);
        await refused(pay(100, "cash2"), /already closed your day/);
        console.log("  ✔ older days first; a short count needs a reason; no payment after closing");

        // 3. Online payments do not go over the counter.
        const gatewayRef = `pay_${tag}`;
        const online = await pay(250, "online", { modeCodeOrId: "upi", transactionRef: gatewayRef, gatewayStatus: "paid_online" });
        assert.equal((await book()).inHandPaise, all - 10000);
        console.log("  ✔ an online payment the same day still goes through");

        // 4. The bank, after the count; then somebody else opens the day and the first count stays.
        await refused(dayClose.addDeposit({ userId: actor, amount: all / 100, day: today, slipNo: tag, actor: me }, tx), /in hand/);
        const some = Math.min(50, (all - 10000) / 100);
        if (some > 0) {
          await dayClose.addDeposit({ userId: actor, amount: some, day: today, slipNo: tag, actor: me }, tx);
          await refused(dayClose.addDeposit({ userId: actor, amount: some, day: today, slipNo: tag, actor: me }, tx), /already entered|in hand/);
        }
        await refused(dayClose.reopenCashDay({ userId: actor, day: today, reason: "my own day", actor: me }, tx), /Somebody else/);
        await refused(dayClose.reopenCashDay({ userId: actor, day: today, reason: "x", actor: other }, tx), /Write why/);
        await dayClose.reopenCashDay({ userId: actor, day: today, reason: "verify script", actor: other }, tx);
        await pay(100, "cash3");
        const again = (await book()).inHandPaise;
        assert.equal(again, all + 10000 - some * 100, "the short count is gone, the bank deposit is not");
        assert.equal((await close(today, again)).difference, 0);
        const day = await dayClose.getCashDay(actor, today, tx);
        assert.deepEqual(day?.earlier.map((c) => [c.difference, c.reason, c.why]), [[-100, "one note missing", "verify script"]]);
        console.log("  ✔ not opened by its own person; opened, ₹100 more, closed again; the first count is still there");

        // 5. Settlement matching.
        const res = await recordSettlement(
          {
            gatewayName: "Verify",
            settlementRef: `SET-${tag}`,
            settledOn: today,
            netPaise: 25000 - 500 - 90,
            csvText: `payment_id,amount,fee,tax\n${gatewayRef},250,5,0.90\npay_unknown_${tag},10,0,0`,
            note: null,
            actorUserId: actor,
          },
          tx,
        );
        assert.equal(res.lines, 2);
        assert.equal(res.matched, 1);
        assert.equal(res.reconciled, false);
        const lines = await tx.select().from(gatewaySettlementLine).where(eq(gatewaySettlementLine.settlementId, res.settlementId));
        const byRef = new Map(lines.map((l) => [l.gatewayRef, l]));
        assert.equal(byRef.get(gatewayRef)?.paymentId, online.paymentId);
        assert.equal(byRef.get(gatewayRef)?.matchStatus, "matched");
        assert.equal(byRef.get(`pay_unknown_${tag}`)?.matchStatus, "unmatched");
        await assert.rejects(
          recordSettlement(
            { gatewayName: "Verify", settlementRef: `SET-${tag}`, settledOn: today, netPaise: 100, csvText: `ref,amount\nx1,1`, note: null, actorUserId: actor },
            tx,
          ),
          /already/i,
        );
        console.log("  ✔ settlement: online payment matched, unknown ref flagged, saved with exceptions; duplicate ref refused");

        throw new Rollback();
      })
      .catch((e) => {
        if (!(e instanceof Rollback)) throw e;
      });
    console.log("OK — everything rolled back.");
  } finally {
    await pool.end();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
