import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  allocateDiscountAcrossInstallments,
  allocatePaymentOldestFirst,
  amountToIndianWords,
  calculateApplicableLateFine,
  deallocateRefundFromInstallments,
  formatInvoiceNumber,
  formatReceiptNumber,
  planLateFineWaiver,
  reconcileInstallmentSchedule,
  type AllocatableInstallment,
} from "../billing-math";
import {
  computeStubPaymentRefSignature,
  computeStubWebhookSignature,
  StubPaymentGateway,
} from "../payment-gateway";

describe("Indian currency-in-words converter", () => {
  it("converts whole rupees, lakhs, crores, and paise cleanly", () => {
    assert.equal(amountToIndianWords(0), "Rupees Zero Only");
    assert.equal(
      amountToIndianWords(67500),
      "Rupees Sixty Seven Thousand Five Hundred Only",
    );
    assert.equal(
      amountToIndianWords(123456.75),
      "Rupees One Lakh Twenty Three Thousand Four Hundred Fifty Six and Seventy Five Paise Only",
    );
    assert.equal(amountToIndianWords(10000000), "Rupees One Crore Only");
  });
});

describe("discount & plan regeneration money maths", () => {
  it("reduces quarterly installments proportionally without losing paise", () => {
    const res = allocateDiscountAcrossInstallments(
      [
        { installmentNo: 1, dueDate: "2026-07-10", amountPaise: 1500000 },
        { installmentNo: 2, dueDate: "2026-10-10", amountPaise: 1500000 },
        { installmentNo: 3, dueDate: "2027-01-10", amountPaise: 1500000 },
        { installmentNo: 4, dueDate: "2027-04-10", amountPaise: 1500000 },
      ],
      2000000, // ₹20,000 discount
    );
    assert.deepEqual(
      res.map((r) => r.netAmountPaise),
      [1000000, 1000000, 1000000, 1000000],
    );
    assert.equal(
      res.reduce((s, r) => s + r.netAmountPaise, 0),
      4000000,
    );
  });

  it("preserves paid installment floor when applying a mid-year concession", () => {
    const res = allocateDiscountAcrossInstallments(
      [
        {
          installmentNo: 1,
          dueDate: "2026-07-10",
          amountPaise: 1500000,
          paidPaise: 1500000, // Already settled!
        },
        { installmentNo: 2, dueDate: "2026-10-10", amountPaise: 1500000, paidPaise: 0 },
        { installmentNo: 3, dueDate: "2027-01-10", amountPaise: 1500000, paidPaise: 0 },
        { installmentNo: 4, dueDate: "2027-04-10", amountPaise: 1500000, paidPaise: 0 },
      ],
      1500000, // ₹15,000 concession -> only reduces Q2..Q4
    );
    assert.deepEqual(
      res.map((r) => r.netAmountPaise),
      [1500000, 1000000, 1000000, 1000000],
    );
  });

  it("reconciles paid amounts safely when hosteller switches to day scholar", () => {
    const reconciled = reconcileInstallmentSchedule({
      targetSlots: [
        { installmentNo: 1, dueDate: "2026-07-10", amountPaise: 2062500 },
        { installmentNo: 2, dueDate: "2026-10-10", amountPaise: 1562500 },
        { installmentNo: 3, dueDate: "2027-01-10", amountPaise: 1562500 },
        { installmentNo: 4, dueDate: "2027-04-10", amountPaise: 1562500 },
      ],
      existingByNo: new Map([
        [1, { dueDate: "2026-07-10", paidPaise: 3262500, status: "paid" }],
      ]),
      asOfDateIso: "2026-08-01",
    });

    // Slot 1 keeps paid amount ₹32,625; excess ₹12,000 reduces Q2..Q4 by ₹4,000 each
    assert.equal(reconciled[0].amountPaise, 3262500);
    assert.equal(reconciled[0].status, "paid");
    assert.deepEqual(
      reconciled.map((r) => r.amountPaise),
      [3262500, 1162500, 1162500, 1162500],
    );
    assert.equal(
      reconciled.reduce((s, r) => s + r.amountPaise, 0),
      6750000,
    );
  });
});

describe("oldest-first payment allocation & refund reversals", () => {
  it("allocates full, partial, and overflowing payments oldest-first and deallocates refunds cleanly", () => {
    const initial: AllocatableInstallment[] = [
      {
        installmentId: 101,
        installmentNo: 1,
        dueDate: "2026-07-10",
        amountPaise: 2000000,
        paidPaise: 0,
        status: "overdue",
      },
      {
        installmentId: 102,
        installmentNo: 2,
        dueDate: "2026-10-10",
        amountPaise: 1500000,
        paidPaise: 0,
        status: "due",
      },
    ];

    // Partial payment ₹12,000 on Inst #1
    const step1 = allocatePaymentOldestFirst({
      installments: initial,
      paymentPaise: 1200000,
      asOfDateIso: "2026-08-01",
    });
    assert.equal(step1.allocatedPaise, 1200000);
    assert.equal(step1.allocations.length, 1);
    assert.equal(step1.allocations[0].newStatus, "partial");
    assert.equal(step1.allocations[0].newPaidPaise, 1200000);

    // Second payment ₹13,000 -> ₹8,000 clears Inst #1 (`paid`) and ₹5,000 goes onto Inst #2 (`partial`)
    const afterStep1: AllocatableInstallment[] = [
      { ...initial[0], paidPaise: 1200000, status: "partial" },
      initial[1],
    ];
    const step2 = allocatePaymentOldestFirst({
      installments: afterStep1,
      paymentPaise: 1300000,
      asOfDateIso: "2026-08-01",
    });
    assert.equal(step2.allocatedPaise, 1300000);
    assert.equal(step2.allocations.length, 2);
    assert.equal(step2.allocations[0].installmentNo, 1);
    assert.equal(step2.allocations[0].newStatus, "paid");
    assert.equal(step2.allocations[1].installmentNo, 2);
    assert.equal(step2.allocations[1].appliedPaise, 500000);
    assert.equal(step2.allocations[1].newStatus, "partial");

    // Refund ₹6,000 -> reverses ₹5,000 from Inst #2 (back to `due`) + ₹1,000 from Inst #1 (`partial`)
    const afterStep2: AllocatableInstallment[] = [
      { ...initial[0], paidPaise: 2000000, status: "paid" },
      { ...initial[1], paidPaise: 500000, status: "partial" },
    ];
    const dealloc = deallocateRefundFromInstallments({
      installments: afterStep2,
      refundPaise: 600000,
      asOfDateIso: "2026-08-01",
    });
    assert.equal(dealloc.length, 2);
    assert.equal(dealloc[0].installmentNo, 2);
    assert.equal(dealloc[0].newPaidPaise, 0);
    assert.equal(dealloc[0].newStatus, "due");
    assert.equal(dealloc[1].installmentNo, 1);
    assert.equal(dealloc[1].newPaidPaise, 1900000);
    assert.equal(dealloc[1].newStatus, "partial");
  });
});

describe("late fee fine rules & receipt numbering & gateway idempotency", () => {
  it("computes late fee after grace days with max cap and subtraction of billed fine", () => {
    const rules = [
      {
        ruleId: 1,
        headId: null,
        afterDays: 7,
        finePerDayRupees: 50,
        maxFineRupees: 500,
        isActive: true,
      },
    ];
    const baseInst = {
      installmentNo: 1,
      dueDate: "2026-08-01",
      amountPaise: 1500000,
      paidPaise: 0,
      status: "overdue" as const,
    };

    // Day 7 -> still inside grace window -> ₹0 fine
    assert.equal(
      calculateApplicableLateFine({
        installments: [baseInst],
        rules,
        asOfDateIso: "2026-08-08",
      }).totalFineRupees,
      0,
    );

    // Day 10 -> 3 chargeable days * ₹50 = ₹150
    assert.equal(
      calculateApplicableLateFine({
        installments: [baseInst],
        rules,
        asOfDateIso: "2026-08-11",
      }).totalFineRupees,
      150,
    );

    // Day 40 -> capped at maxFine ₹500; subtracting ₹150 already billed -> ₹350 net additional
    assert.equal(
      calculateApplicableLateFine({
        installments: [{ ...baseInst, billedFinePaise: 15000 }],
        rules,
        asOfDateIso: "2026-09-10",
      }).totalFineRupees,
      350,
    );
  });

  it("tracks late fines per installment so a paid fined installment never hides a new one", () => {
    const rules = [
      { ruleId: 1, headId: null, afterDays: 0, finePerDayRupees: 10, maxFineRupees: 500, isActive: true },
    ];
    // Inst #1 was fined ₹300 and is now paid; inst #2 is 5 days overdue -> ₹50 is due.
    const res = calculateApplicableLateFine({
      installments: [
        { installmentNo: 1, dueDate: "2026-07-01", amountPaise: 1030000, paidPaise: 1030000, billedFinePaise: 30000, status: "paid" },
        { installmentNo: 2, dueDate: "2026-10-01", amountPaise: 1000000, paidPaise: 0, status: "overdue" },
      ],
      rules,
      asOfDateIso: "2026-10-06",
    });
    assert.equal(res.totalFineRupees, 50);
    assert.deepEqual(res.breakdown.map((b) => [b.installmentNo, b.finePaise]), [[2, 5000]]);

    // Same day again after posting -> nothing more.
    const again = calculateApplicableLateFine({
      installments: [
        { installmentNo: 2, dueDate: "2026-10-01", amountPaise: 1005000, paidPaise: 0, billedFinePaise: 5000, status: "overdue" },
      ],
      rules,
      asOfDateIso: "2026-10-06",
    });
    assert.equal(again.totalFinePaise, 0);

    // A waived ₹50 is not charged again; two more days add only ₹20.
    const afterWaiver = calculateApplicableLateFine({
      installments: [
        { installmentNo: 2, dueDate: "2026-10-01", amountPaise: 1000000, paidPaise: 0, billedFinePaise: 5000, waivedFinePaise: 5000, status: "overdue" },
      ],
      rules,
      asOfDateIso: "2026-10-08",
    });
    assert.equal(afterWaiver.totalFinePaise, 2000);
  });

  it("waives only the unpaid, not-yet-waived part of a posted fine", () => {
    const plan = planLateFineWaiver([
      // ₹100 fine posted, nothing paid -> all ₹100 waivable
      { installmentId: 11, amountPaise: 1010000, paidPaise: 0, billedFinePaise: 10000, waivedFinePaise: 0, status: "overdue" },
      // ₹200 fine posted, ₹40 already waived, only ₹60 still unpaid -> ₹60
      { installmentId: 12, amountPaise: 1016000, paidPaise: 1010000, billedFinePaise: 20000, waivedFinePaise: 4000, status: "partial" },
      // paid in full -> nothing
      { installmentId: 13, amountPaise: 1005000, paidPaise: 1005000, billedFinePaise: 5000, waivedFinePaise: 0, status: "paid" },
    ]);
    assert.equal(plan.totalPaise, 16000);
    assert.deepEqual(plan.items, [
      { installmentId: 11, waivePaise: 10000 },
      { installmentId: 12, waivePaise: 6000 },
    ]);
  });

  it("formats sequential receipt & invoice numbers deterministically per AY", () => {
    assert.equal(
      formatReceiptNumber("RCP-{AY}-{SEQ5}", {
        ayLabel: "2026-27",
        year: 2026,
        seq: 1,
      }),
      "RCP-2026-27-00001",
    );
    assert.equal(
      formatReceiptNumber("RCP-{AY}-{SEQ5}", {
        ayLabel: "2026-27",
        year: 2026,
        seq: 2,
      }),
      "RCP-2026-27-00002",
    );
    assert.equal(
      formatInvoiceNumber({ ayLabel: "2026-27", seq: 42 }),
      "INV-2026-27-00042",
    );
  });

  it("verifies StubPaymentGateway signatures and rejects tampered callbacks or webhooks", async () => {
    const gw = new StubPaymentGateway();
    const order = await gw.createOrder({
      enrollmentId: 10,
      invoiceId: 20,
      invoiceNo: "INV-2026-27-00001",
      amountRupees: 20625,
      studentName: "Test Student",
      idempotencyKey: "idem_test_1",
      callbackUrl: "/fees/pay/callback",
    });

    const validRefSig = computeStubPaymentRefSignature(
      order.gatewayOrderRef,
      "PAY_XYZ",
    );
    const ok = await gw.verifyCallback({
      gatewayOrderRef: order.gatewayOrderRef,
      gatewayPaymentRef: "PAY_XYZ",
      signature: validRefSig,
      amountRupees: 20625,
    });
    assert.equal(ok.verified, true);
    assert.equal(ok.status, "paid");

    const bad = await gw.verifyCallback({
      gatewayOrderRef: order.gatewayOrderRef,
      gatewayPaymentRef: "PAY_XYZ",
      signature: "deadbeef",
      amountRupees: 20625,
    });
    assert.equal(bad.verified, false);
    assert.equal(bad.status, "failed");

    const rawBody = JSON.stringify({
      event: "payment.captured",
      gatewayOrderRef: order.gatewayOrderRef,
      gatewayPaymentRef: "PAY_WH_1",
      amountRupees: 20625,
      idempotencyKey: "idem_test_1",
    });
    const whOk = await gw.parseWebhook({
      rawBody,
      signatureHeader: computeStubWebhookSignature(rawBody),
    });
    assert.equal(whOk.verified, true);
    assert.equal(whOk.eventType, "payment.captured");
    assert.equal(whOk.idempotencyKey, "idem_test_1");

    const whBad = await gw.parseWebhook({ rawBody, signatureHeader: "bad_sig" });
    assert.equal(whBad.verified, false);
  });
});
