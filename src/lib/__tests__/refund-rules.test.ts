import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  afterRefundPaise,
  cautionDepositHeld,
  creditBalancePaise,
  depositOutPaise,
  openClaimsPaise,
  paymentModeLabel,
  pickPaymentsForCreditRefund,
  readPayout,
  readRefundFilter,
  refundNo,
  refundQuery,
  refundsSheet,
  refundStatusText,
  refundSteps,
  validateCreditClaim,
  type RefundRow,
} from "../refund-rules";

describe("refunds: credit balance", () => {
  it("is what was paid beyond the bill, never negative", () => {
    // Paid ₹60,000, then a ₹10,000 discount cut the bill to ₹50,000.
    assert.equal(creditBalancePaise(5000000, 6000000), 1000000);
    assert.equal(creditBalancePaise(5000000, 4000000), 0);
  });

  it("counts every refund that is not over, of any kind", () => {
    const open = openClaimsPaise([
      { status: "requested", amountPaise: 100 },
      { status: "approved", amountPaise: 200 },
      { status: "processed", amountPaise: 400 },
      { status: "rejected", amountPaise: 800 },
      { status: "requested", amountPaise: 1600 },
    ]);
    assert.equal(open, 1900);
  });

  it("takes credit refunds from the newest payments first, within what each can still return", () => {
    const payments = [
      { paymentId: 1, paidOn: "2026-07-10 10:00:00", amountPaise: 3000000, isReversal: false, committedPaise: 0 },
      { paymentId: 2, paidOn: "2026-10-10 10:00:00", amountPaise: 500000, isReversal: false, committedPaise: 100000 },
      { paymentId: 3, paidOn: "2026-10-11 10:00:00", amountPaise: -50000, isReversal: true, committedPaise: 0 },
    ];
    assert.deepEqual(pickPaymentsForCreditRefund(payments, 300000), [{ paymentId: 2, amountPaise: 300000 }]);
    assert.deepEqual(pickPaymentsForCreditRefund(payments, 1000000), [
      { paymentId: 2, amountPaise: 400000 },
      { paymentId: 1, amountPaise: 600000 },
    ]);
    assert.equal(pickPaymentsForCreditRefund(payments, 3500000), null);
    assert.equal(pickPaymentsForCreditRefund(payments, 0), null);
  });
});

describe("refunds: caution deposit", () => {
  it("holds what refundable heads charged less what was already released", () => {
    const held = cautionDepositHeld([
      { headId: 7, headName: "Caution Deposit", isRefundable: true, source: "structure", amountPaise: 1000000 },
      { headId: 1, headName: "Tuition", isRefundable: false, source: "structure", amountPaise: 5000000 },
      { headId: 7, headName: "Caution Deposit", isRefundable: true, source: "adjustment", amountPaise: -400000 },
      { headId: null, headName: null, isRefundable: false, source: "late_fine", amountPaise: 5000 },
    ]);
    assert.deepEqual(held, [{ headId: 7, headName: "Caution Deposit", chargedPaise: 1000000, releasedPaise: 400000, heldPaise: 600000 }]);
  });

  it("returns nothing when no refundable head was charged", () => {
    assert.deepEqual(cautionDepositHeld([{ headId: 1, headName: "Tuition", isRefundable: false, source: "structure", amountPaise: 1 }]), []);
  });
});

describe("refunds: validating credit claims", () => {
  it("limits refunds to the available credit", () => {
    assert.equal(validateCreditClaim({ kind: "excess", amountPaise: 1000, availableCreditPaise: 1000 }), null);
    assert.match(validateCreditClaim({ kind: "excess", amountPaise: 1001, availableCreditPaise: 1000 }) ?? "", /Only ₹10 was paid too much/);
    assert.match(validateCreditClaim({ kind: "excess", amountPaise: 10, availableCreditPaise: 0 }) ?? "", /Nothing was paid too much/);
    assert.ok(validateCreditClaim({ kind: "excess", amountPaise: 0, availableCreditPaise: 10 }));
  });

  it("moves credit only to the same student's other enrollment, up to what it owes", () => {
    const ok = { sameStudent: true, sameEnrollment: false, duePaise: 5000 };
    assert.equal(validateCreditClaim({ kind: "credit_transfer", amountPaise: 5000, availableCreditPaise: 9000, target: ok }), null);
    assert.ok(validateCreditClaim({ kind: "credit_transfer", amountPaise: 5001, availableCreditPaise: 9000, target: ok }));
    assert.ok(validateCreditClaim({ kind: "credit_transfer", amountPaise: 100, availableCreditPaise: 9000, target: { ...ok, sameStudent: false } }));
    assert.ok(validateCreditClaim({ kind: "credit_transfer", amountPaise: 100, availableCreditPaise: 9000, target: { ...ok, sameEnrollment: true } }));
    assert.ok(validateCreditClaim({ kind: "credit_transfer", amountPaise: 100, availableCreditPaise: 9000, target: null }));
  });

  it("labels the internal transfer mode", () => {
    assert.equal(paymentModeLabel("credit_transfer", null), "Credit transfer (internal)");
    assert.equal(paymentModeLabel("upi", "UPI"), "UPI");
    assert.equal(paymentModeLabel(null, null), "Cash");
  });
});

describe("refunds: what one does to the bill", () => {
  const bill = { netPaise: 7500000, paidPaise: 3400000, otherOpenPaise: 0 };

  it("makes the money due again, or closes the bill when the student left", () => {
    const r = { kind: "payment" as const, amountPaise: 2000000, depositPaise: 0 };
    assert.deepEqual(afterRefundPaise(bill, { ...r, studentLeft: false }), { leftPaise: 6100000, closedPaise: 0 });
    assert.deepEqual(afterRefundPaise(bill, { ...r, studentLeft: true }), { leftPaise: 0, closedPaise: 6100000 });
    // Another refund on its way counts too.
    assert.equal(afterRefundPaise({ ...bill, otherOpenPaise: 400000 }, { ...r, studentLeft: true }).closedPaise, 6500000);
  });

  it("lets the deposit pay the bill first, unless the student left", () => {
    assert.equal(depositOutPaise({ netPaise: 7500000, paidPaise: 7500000, otherOpenPaise: 0 }, 500000, false), 500000);
    assert.equal(depositOutPaise({ netPaise: 7500000, paidPaise: 7200000, otherOpenPaise: 0 }, 500000, false), 200000);
    assert.equal(depositOutPaise(bill, 500000, false), 0);
    assert.equal(depositOutPaise(bill, 500000, true), 500000);
    // Never more than was paid, and never money that was paid too much before.
    assert.equal(depositOutPaise({ netPaise: 7500000, paidPaise: 300000, otherOpenPaise: 0 }, 500000, true), 300000);
    assert.equal(depositOutPaise({ netPaise: 7500000, paidPaise: 7600000, otherOpenPaise: 0 }, 500000, false), 500000);
    assert.deepEqual(afterRefundPaise(bill, { kind: "caution_deposit", amountPaise: 500000, depositPaise: 500000, studentLeft: true }), { leftPaise: 0, closedPaise: 4100000 });
  });
});

describe("refunds: the steps", () => {
  const all = { asks: true, approves: true, pays: true };
  it("never lets anybody approve their own", () => {
    const own = refundSteps({ status: "asked", askedBy: 5 }, { userId: 5, ...all });
    assert.deepEqual({ approve: own.approve, refuse: own.refuse, pay: own.pay, takeBack: own.takeBack }, { approve: false, refuse: false, pay: false, takeBack: true });
    assert.match(own.why ?? "", /somebody else/);
    const other = refundSteps({ status: "asked", askedBy: 5 }, { userId: 6, ...all });
    assert.deepEqual(other, { approve: true, refuse: true, pay: false, takeBack: false, why: null });
  });
  it("is paid only after approving, and is over after that", () => {
    assert.equal(refundSteps({ status: "approved", askedBy: 5 }, { userId: 5, asks: true, approves: false, pays: true }).pay, true);
    assert.equal(refundSteps({ status: "approved", askedBy: 5 }, { userId: 7, asks: false, approves: true, pays: false }).pay, false);
    for (const status of ["paid", "refused", "withdrawn"] as const) {
      assert.deepEqual(refundSteps({ status, askedBy: 5 }, { userId: 6, ...all }), { approve: false, refuse: false, pay: false, takeBack: false, why: null });
    }
  });
  it("needs the number of everything but cash", () => {
    const modes = ["cash", "upi", "cheque"];
    assert.deepEqual(readPayout({ mode: "cash", number: "12" }, modes), { mode: "cash", number: null });
    assert.deepEqual(readPayout({ mode: "upi", number: " 512345678901 " }, modes), { mode: "upi", number: "512345678901" });
    assert.deepEqual(readPayout({ mode: "upi", number: "" }, modes), { error: "Enter the UPI number (UTR)." });
    assert.deepEqual(readPayout({ mode: "cheque", number: "" }, modes), { error: "Enter the cheque number." });
    assert.ok("error" in readPayout({ mode: "", number: "" }, modes));
    assert.ok("error" in readPayout({ mode: "gold", number: "1" }, modes));
  });
  it("says in words how it ended", () => {
    assert.equal(refundStatusText({ status: "paid", kind: "payment", amount: 5 }), "Paid");
    assert.equal(refundStatusText({ status: "paid", kind: "credit_transfer", amount: 5 }), "Moved");
    assert.equal(refundStatusText({ status: "paid", kind: "caution_deposit", amount: 0 }), "Taken for the bill");
    assert.equal(refundNo(12), "RF-00012");
  });
});

describe("refunds: the list", () => {
  it("reads the filter and leaves out what makes no sense", () => {
    const f = readRefundFilter({ q: " Asha ", status: "asked", kind: "gold", from: "2026-12-25", to: "2026-12-01" });
    assert.deepEqual(f, { q: "Asha", status: "asked", kind: null, from: "2026-12-01", to: "2026-12-25" });
    assert.equal(refundQuery(f), "q=Asha&status=asked&from=2026-12-01&to=2026-12-25");
    assert.equal(refundQuery(readRefundFilter({ status: ["asked", "paid"], from: "yesterday" })), "");
  });
  it("puts as many cells in a row as in the heading", () => {
    const row: RefundRow = {
      requestId: 3, enrollmentId: 1, name: "Asha", admissionNo: "A1", rollNo: null, programmeName: "GNM", yearNo: 1, kind: "payment", amount: 500, reason: "Left", studentLeft: true,
      status: "paid", askedOn: "2026-12-24", askedBy: "mir", decidedOn: "2026-12-25", decidedBy: "principal", decisionNote: null, paidOn: "2026-12-25", paidBy: "mir", mode: "UPI", number: "9",
    };
    const { rows } = refundsSheet({ college: "K", filter: readRefundFilter({}), list: [row] });
    assert.equal(rows[2].length, rows[3].length);
    assert.equal(rows[3][0], "RF-00003");
    assert.equal(rows[3][15], "25/12/2026");
  });
});
