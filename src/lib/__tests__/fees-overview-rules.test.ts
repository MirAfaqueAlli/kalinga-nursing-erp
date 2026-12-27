import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { filterFeeRows, isFeeShow, readRupees, rupees, summarizeFeeBatches, yearsWithoutFees, type FeeRow } from "../fees-overview-rules";

const row = (x: Partial<FeeRow>): FeeRow => ({
  enrollmentId: 1,
  studentId: 1,
  name: "Asha",
  admissionNo: "KNC-1",
  rollNo: null,
  programmeId: 1,
  programmeName: "B.Sc Nursing",
  batchId: 1,
  batchName: "2025-2029",
  ayId: 2,
  ayLabel: "2026-2027",
  yearNo: 2,
  isHosteller: false,
  current: true,
  hasFeePlan: true,
  invoiceNo: "INV-1",
  netTotal: 0,
  totalPaid: 0,
  totalDue: 0,
  overdue: 0,
  nextDate: null,
  ...x,
});

// Asha: this year without a bill, ₹60,000 of the last year not paid. Bina: paid in full. Chitra left owing ₹500.
const rows = [
  row({ enrollmentId: 2, rollNo: "R-1", hasFeePlan: false, invoiceNo: null }),
  row({ enrollmentId: 1, yearNo: 1, ayId: 1, ayLabel: "2025-2026", current: false, netTotal: 75000, totalPaid: 15000, totalDue: 60000, overdue: 60000 }),
  row({ enrollmentId: 3, studentId: 2, name: "Bina", admissionNo: "KNC-2", netTotal: 100.1, totalPaid: 100.1 }),
  row({ enrollmentId: 4, studentId: 2, name: "Bina", admissionNo: "KNC-2", yearNo: 1, ayId: 1, current: false, netTotal: 200.2, totalPaid: 200.2 }),
  row({ enrollmentId: 5, studentId: 3, name: "Chitra", admissionNo: "KNC-3", batchId: 2, batchName: "2020-2024", current: false, netTotal: 500, totalDue: 500 }),
  row({ enrollmentId: 6, studentId: 4, name: "Divya", admissionNo: "KNC-4", batchId: 3, batchName: "2019-2023", current: false, netTotal: 500, totalPaid: 500 }),
];
const ids = (list: FeeRow[]) => list.map((r) => r.enrollmentId);

describe("fees overview", () => {
  it("lists current students, and earlier years only while they are owed", () => {
    assert.deepEqual(ids(filterFeeRows(rows, {})), [2, 1, 3, 5]);
  });
  it("shows who still has to pay, who is overdue and who has no bill", () => {
    assert.deepEqual(ids(filterFeeRows(rows, { show: "due" })), [1, 5]);
    assert.deepEqual(ids(filterFeeRows(rows, { show: "overdue" })), [1]);
    assert.deepEqual(ids(filterFeeRows(rows, { show: "nobill" })), [2]);
    assert.deepEqual(ids(filterFeeRows(rows, { show: "due", batchId: 1 })), [1]);
  });
  it("finds the earlier year by the roll number of this year", () => {
    assert.deepEqual(ids(filterFeeRows(rows, { q: " r-1 " })), [2, 1]);
    assert.deepEqual(ids(filterFeeRows(rows, { q: "nobody" })), []);
  });
  it("adds a batch up over all its years, and matches its lists", () => {
    const [old, now, ...rest] = summarizeFeeBatches(rows);
    assert.equal(rest.length, 0); // Divya's batch owes nothing and nobody studies in it.
    assert.deepEqual(old, { batchId: 2, name: "2020-2024", programmeName: "B.Sc Nursing", students: 0, total: 500, paid: 0, due: 500, overdue: 0, noBill: 0 });
    assert.deepEqual(now, { batchId: 1, name: "2025-2029", programmeName: "B.Sc Nursing", students: 2, total: 75300.3, paid: 15300.3, due: 60000, overdue: 60000, noBill: 1 });
    assert.equal(now.due, filterFeeRows(rows, { batchId: 1, show: "due" }).reduce((n, r) => n + r.totalDue, 0));
  });
  it("names the years that have students but no fee amounts", () => {
    assert.deepEqual(
      yearsWithoutFees(rows, []).map((y) => [y.yearNo, y.ayId, y.students]),
      [[2, 2, 2]],
    );
    assert.deepEqual(yearsWithoutFees(rows, [{ programmeId: 1, ayId: 2, yearNo: 2 }]), []);
    // Amounts of another session do not count.
    assert.equal(yearsWithoutFees(rows, [{ programmeId: 1, ayId: 1, yearNo: 2 }]).length, 1);
  });
  it("reads amounts as people type them", () => {
    assert.equal(readRupees("₹3,500.50"), 3500.5);
    for (const x of ["", "0", "-5", "abc", "1.234", "1e5"]) assert.equal(readRupees(x), null, x);
  });
  it("writes rupees short", () => {
    assert.equal(rupees(34000), "₹34,000");
    assert.equal(rupees(100.5), "₹100.50");
    assert.equal(rupees(0), "₹0");
    assert.equal(rupees(0.29), "₹0.29");
  });
  it("knows its own filters", () => {
    assert.equal(isFeeShow("due"), true);
    assert.equal(isFeeShow("paid"), false);
    assert.equal(isFeeShow(undefined), false);
  });
});
