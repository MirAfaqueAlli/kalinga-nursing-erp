import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { clock, groupByStudent, isBankPaper, numberLabel, quickAmounts, readCounterPayment, receiptLines, threeMonthsBefore, type CounterInput, type CounterInstallment } from "../counter-rules";
import type { FeeRow } from "../fees-overview-rules";

const by = { modes: ["cash", "upi", "cheque", "dd", "wallet"], today: "2026-12-25", earliest: "2026-07-01" };
const typed = (x: Partial<CounterInput>): CounterInput => ({
  amount: "3500",
  mode: "cash",
  number: "",
  bank: "",
  chequeDate: "",
  paidOn: "2026-12-25",
  note: "",
  removeFine: false,
  fineReason: "",
  ...x,
});
const read = (x: Partial<CounterInput>) => readCounterPayment(typed(x), by);
const error = (x: Partial<CounterInput>) => {
  const r = read(x);
  return "error" in r ? r.error : null;
};
const value = (x: Partial<CounterInput>) => {
  const r = read(x);
  assert.ok("value" in r, JSON.stringify(r));
  return r.value;
};

describe("a payment at the counter", () => {
  it("reads the amount as people write it", () => {
    assert.equal(value({ amount: "₹ 1,03,500.50" }).amount, 103500.5);
    for (const amount of ["", "0", "-5", "abc", "1.234", "1e5", "0.00"]) assert.match(error({ amount })!, /amount/, amount);
  });
  it("wants a number for everything except cash", () => {
    assert.equal(value({ number: "typed by mistake" }).number, null);
    assert.equal(error({ mode: "upi" }), "Enter the UPI number (UTR).");
    assert.equal(error({ mode: "wallet" }), "Enter the payment number.");
    assert.equal(value({ mode: "upi", number: " UTR1 " }).number, "UTR1");
    assert.match(error({ mode: "bitcoin", number: "1" })!, /how it was paid/);
  });
  it("wants the bank and date of a cheque, and refuses one the bank would not take", () => {
    const cheque = { mode: "cheque", number: "000123" };
    assert.equal(error(cheque), "Enter the bank of the cheque.");
    assert.equal(error({ ...cheque, bank: "SBI" }), "Choose the date written on the cheque.");
    assert.match(error({ ...cheque, bank: "SBI", chequeDate: "2026-12-26" })!, /later date/);
    assert.match(error({ ...cheque, bank: "SBI", chequeDate: "2026-09-24" })!, /3 months/);
    assert.equal(value({ ...cheque, bank: "SBI", chequeDate: "2026-09-25" }).chequeDate, "2026-09-25");
    assert.equal(error({ ...cheque, mode: "dd" }), "Enter the bank of the draft.");
    assert.equal(value({ bank: "SBI", chequeDate: "2026-12-01" }).bank, null); // cash
  });
  it("takes no date after today or before the fees began", () => {
    assert.match(error({ paidOn: "2027-06-30" })!, /after today/);
    assert.equal(error({ paidOn: "2019-01-01" }), "The date can't be before 01/07/2026, when these fees began.");
    assert.match(error({ paidOn: "2026-02-30" })!, /Choose the date/);
    assert.equal(value({ paidOn: "2026-07-01" }).paidOn, "2026-07-01");
  });
  it("wants a reason when the late fine is removed", () => {
    assert.match(error({ removeFine: true, fineReason: " a " })!, /late fine/);
    assert.equal(value({ removeFine: true, fineReason: "Illness" }).fineReason, "Illness");
    assert.equal(value({ fineReason: "left over" }).fineReason, null);
  });
  it("counts three months back, also at the end of a month", () => {
    assert.equal(threeMonthsBefore("2026-12-25"), "2026-09-25");
    assert.equal(threeMonthsBefore("2026-05-31"), "2026-02-28");
    assert.equal(threeMonthsBefore("2027-02-10"), "2026-11-10");
  });
  it("names the numbers", () => {
    assert.equal(numberLabel("cash"), null);
    assert.equal(numberLabel("dd"), "Draft number");
    assert.equal(isBankPaper("upi"), false);
  });
  it("writes the time", () => {
    assert.equal(clock("2026-12-24 22:23:10"), "10:23 PM");
    assert.equal(clock("2026-12-24 00:05:00"), "12:05 AM");
    assert.equal(clock("2026-12-24 12:00:00"), "12:00 PM");
    assert.equal(clock("2026-12-24"), "");
  });
});

describe("students at the counter", () => {
  const row = (x: Partial<FeeRow>): FeeRow => ({
    enrollmentId: 2, studentId: 1, name: "Asha", admissionNo: "KNC-1", rollNo: "R-1", programmeId: 1, programmeName: "GNM", batchId: 1, batchName: "2025-2028",
    ayId: 2, ayLabel: "2026-27", yearNo: 2, isHosteller: false, current: true, hasFeePlan: true, invoiceNo: "I", netTotal: 0, totalPaid: 0, totalDue: 0, overdue: 0, nextDate: null, ...x,
  });
  it("shows a student once and opens the oldest year still to pay", () => {
    const [asha, ...rest] = groupByStudent([row({ totalDue: 20000.5 }), row({ enrollmentId: 1, yearNo: 1, current: false, totalDue: 60000.2, overdue: 60000.2 })]);
    assert.equal(rest.length, 0);
    assert.deepEqual([asha.enrollmentId, asha.yearNo, asha.due, asha.overdue, asha.current], [1, 2, 80000.7, 60000.2, true]);
  });
  it("opens the current year when nothing is owed, and says when there is no bill", () => {
    const [a] = groupByStudent([row({ hasFeePlan: false }), row({ enrollmentId: 1, yearNo: 1, current: false })]);
    assert.deepEqual([a.enrollmentId, a.noBill], [2, true]);
    const [left] = groupByStudent([row({ enrollmentId: 1, yearNo: 1, current: false, totalDue: 1 }), row({ enrollmentId: 3, yearNo: 3, current: false, totalDue: 5 })]);
    assert.deepEqual([left.enrollmentId, left.yearNo, left.noBill], [1, 3, false]);
  });
});

describe("quick amounts", () => {
  const i = (no: number, left: number, x: Partial<CounterInstallment> = {}): CounterInstallment => ({
    no, due: "2026-11-01", amount: 12000, paid: 12000 - left, left, overdue: false, fineToAdd: 0, fineInside: 0, ...x,
  });
  it("is the oldest unpaid instalment, and all of them", () => {
    assert.deepEqual(quickAmounts([i(1, 0), i(2, 4000), i(3, 12000)], false), { next: { no: 2, amount: 4000 }, all: 16000 });
    assert.deepEqual(quickAmounts([i(1, 0)], false), { next: null, all: 0 });
  });
  it("has the late fine, unless it is removed", () => {
    const list = [i(1, 12380, { fineInside: 380, fineToAdd: 20 }), i(2, 100.5)];
    assert.deepEqual(quickAmounts(list, false), { next: { no: 1, amount: 12400 }, all: 12500.5 });
    assert.deepEqual(quickAmounts(list, true), { next: { no: 1, amount: 12000 }, all: 12100.5 });
  });
});

describe("receipt lines", () => {
  const student = { yearNo: 1, ayLabel: "2026-27" };
  it("names each instalment the money went to", () => {
    const parts = [{ no: 1, due: "2026-11-01", amount: 500, left: 0 }, { no: 2, due: "2026-12-01", amount: 250, left: 750 }];
    assert.deepEqual(receiptLines({ amount: 750, parts, student }), [
      { text: "1st Year fees, 2026-27, instalment 1, last date 01/11/2026", amount: 500 },
      { text: "1st Year fees, 2026-27, instalment 2 (part), last date 01/12/2026", amount: 250 },
    ]);
  });
  it("is one line when that was not kept", () => {
    assert.deepEqual(receiptLines({ amount: 750, parts: null, student }), [{ text: "1st Year fees, 2026-27", amount: 750 }]);
  });
});
