import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { deallocateRefundFromInstallments } from "../billing-math";
import {
  cancelRefusal,
  isInternal,
  periodText,
  readReceiptFilter,
  receiptFacts,
  receiptMark,
  receiptQuery,
  receiptsSheet,
  returnDateProblem,
  withoutCancelled,
  type ReceiptRow,
} from "../receipt-rules";

const own = { userId: 7, collects: true, approves: true, takenBy: 7, enteredOn: "2026-12-25", today: "2026-12-25", dayClosed: false };

describe("receipts: who may cancel", () => {
  it("lets the person who took it cancel the same day until the day is closed", () => {
    assert.equal(cancelRefusal(own), null);
    assert.equal(cancelRefusal({ ...own, approves: false }), null);
    assert.match(cancelRefusal({ ...own, dayClosed: true }) ?? "", /closed this day/);
    assert.match(cancelRefusal({ ...own, enteredOn: "2026-12-24" }) ?? "", /earlier day/);
  });
  it("counts the day it was typed, not the date of the payment", () => {
    // Typed today for last week: still today's mistake.
    assert.equal(cancelRefusal({ ...own, enteredOn: own.today }), null);
  });
  it("lets somebody else cancel only with the right to approve", () => {
    const other = { ...own, takenBy: 9, enteredOn: "2026-11-01", dayClosed: true };
    assert.equal(cancelRefusal(other), null);
    assert.ok(cancelRefusal({ ...other, approves: false }));
    assert.equal(cancelRefusal({ ...other, takenBy: null }), null);
  });
  it("refuses a date a cheque can't have come back on", () => {
    const x = { paidOn: "2026-12-16", today: "2026-12-25" };
    assert.equal(returnDateProblem("2026-12-16", x), null);
    assert.equal(returnDateProblem("2026-12-25", x), null);
    assert.match(returnDateProblem("2026-12-15", x) ?? "", /16\/12\/2026/);
    assert.match(returnDateProblem("2026-12-26", x) ?? "", /after today/);
    assert.match(returnDateProblem("", x) ?? "", /Choose/);
    assert.ok(returnDateProblem("2026-02-31", x));
  });
  it("knows money that never came over the counter", () => {
    assert.equal(isInternal({ mode: "cash", gatewayStatus: "counter" }), false);
    assert.equal(isInternal({ mode: "upi", gatewayStatus: "paid_online" }), true);
    assert.equal(isInternal({ mode: "credit_transfer", gatewayStatus: "counter" }), true);
  });
});

describe("receipts: what a cancelled one does to a day", () => {
  const row = (paymentId: number, gatewayStatus: string, reversedPaymentId: number | null = null) => ({ paymentId, gatewayStatus, reversedPaymentId });
  it("leaves out the pair when both are there, and nothing else", () => {
    const rows = [row(1, "counter"), row(2, "counter"), row(3, "receipt_cancelled", 1), row(4, "refund_reversal", 2)];
    assert.deepEqual(withoutCancelled(rows).map((r) => r.paymentId), [2, 4]);
  });
  it("keeps a receipt cancelled after its day was closed, and a returned cheque", () => {
    assert.equal(withoutCancelled([row(1, "counter")]).length, 1);
    assert.equal(withoutCancelled([row(3, "receipt_cancelled", 1)]).length, 1);
    assert.equal(withoutCancelled([row(1, "counter"), row(2, "cheque_returned", 1)]).length, 2);
  });
  it("takes the money off the latest last date first, also when a charge has a higher number", () => {
    const slot = (installmentId: number, installmentNo: number, dueDate: string, paidPaise: number) => ({ installmentId, installmentNo, dueDate, amountPaise: 1000, paidPaise, status: "paid" as const });
    const parts = deallocateRefundFromInstallments({
      installments: [slot(1, 1, "2026-07-01", 1000), slot(2, 2, "2026-10-01", 1000), slot(3, 3, "2026-08-01", 1000)],
      refundPaise: 1500,
      asOfDateIso: "2026-12-25",
      latestDateFirst: true,
    });
    assert.deepEqual(parts.map((p) => [p.installmentId, p.newPaidPaise]), [[2, 0], [3, 500]]);
  });
});

describe("receipts: the list", () => {
  it("reads the filter and drops what makes no sense", () => {
    assert.deepEqual(readReceiptFilter({ q: " RCP ", from: "2026-12-20", to: "2026-12-01", mode: "upi", by: "5", show: "cancelled" }), {
      q: "RCP", from: "2026-12-01", to: "2026-12-20", mode: "upi", by: 5, show: "cancelled",
    });
    assert.deepEqual(readReceiptFilter({ q: ["a", "b"], from: "2026-02-31", mode: "x'; drop", by: "-1", show: "all" }), { q: "", from: "", to: "", mode: "", by: null, show: null });
    assert.equal(receiptQuery(readReceiptFilter({})), "");
    assert.equal(receiptQuery(readReceiptFilter({ q: "a&b", by: "5" })), "q=a%26b&by=5");
  });
  it("names the period and the state", () => {
    assert.equal(periodText({ from: "2026-12-25", to: "2026-12-25" }), "Receipts of 25/12/2026");
    assert.equal(periodText({ from: "", to: "2026-12-25" }), "Receipts up to 25/12/2026");
    assert.equal(receiptMark({ voided: null, givenBack: 0, amount: 100 }), null);
    assert.equal(receiptMark({ voided: null, givenBack: 40, amount: 100 })?.text, "Part given back");
    assert.equal(receiptMark({ voided: null, givenBack: 100, amount: 100 })?.text, "Given back");
    assert.equal(receiptMark({ voided: "cheque_returned", givenBack: 0, amount: 100 })?.text, "Cheque returned");
  });
  it("gives every row of the Excel the same columns", () => {
    const r: ReceiptRow = {
      receiptId: 1, receiptNo: "RCP-1", paidOn: "2026-12-16 11:50:21", enteredOn: "2026-12-18", enrollmentId: 1, name: "A", admissionNo: "K1", rollNo: null,
      programmeName: "GNM", yearNo: 1, amount: 100, mode: "cash", modeLabel: "Cash", number: null, takenBy: null, voided: "receipt_cancelled", reason: "Typed twice", givenBack: 0,
    };
    const s = receiptsSheet({ college: "C", filter: readReceiptFilter({}), list: [r] });
    assert.equal(s.rows[3].length, s.rows[2].length);
    assert.equal(s.widths?.length, s.rows[2].length);
    assert.equal(s.rows[3][12], "Cancelled");
  });
  it("shows no time on a payment entered on a later day", () => {
    const base = {
      receiptNo: "RCP-1", paidOn: "2026-12-16 11:50:21", enteredOn: "2026-12-16", time: "11:50 AM", invoice: { invoiceNo: "INV-1" }, modeCode: "cheque", modeLabel: "Cheque",
      transactionRef: "123456", bankName: "SBI", chequeDate: "2026-12-10",
      student: { name: "A", admissionNo: "K1", rollNo: null, programmeName: "GNM", yearNo: 1, ayLabel: "2026-27" },
    };
    const facts = new Map(receiptFacts(base));
    assert.equal(facts.get("Date"), "16/12/2026, 11:50 AM");
    assert.equal(facts.has("Entered on"), false);
    assert.equal(facts.get("Cheque number"), "123456, SBI, dated 10/12/2026");
    const late = new Map(receiptFacts({ ...base, enteredOn: "2026-12-18" }));
    assert.equal(late.get("Date"), "16/12/2026");
    assert.equal(late.get("Entered on"), "18/12/2026");
  });
});
