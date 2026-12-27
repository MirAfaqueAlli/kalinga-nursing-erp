import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { duesQuery, duesSheet, filterDues, groupDues, readDuesFilter, type DuesExtra } from "../dues-rules";
import type { FeeRow } from "../fees-overview-rules";

const row = (x: Partial<FeeRow>): FeeRow => ({
  enrollmentId: 1, studentId: 1, name: "Asha", admissionNo: "KNC-1", rollNo: "R-1", programmeId: 1, programmeName: "GNM", batchId: 1, batchName: "2025-2028",
  ayId: 2, ayLabel: "2026-27", yearNo: 1, isHosteller: false, current: true, hasFeePlan: true, invoiceNo: "I", netTotal: 0, totalPaid: 0, totalDue: 0, overdue: 0, nextDate: null, ...x,
});
const extra = (x: Partial<DuesExtra>): DuesExtra => ({ remindedOn: null, remindedLately: false, promisedOn: null, hasEmail: true, phones: [{ who: "Student", phone: "99" }], ...x });
const today = "2026-12-25";

const rows = [
  // Asha owes for two years; Bina paid; Chitra left owing; Divya's date is still to come.
  row({ enrollmentId: 2, yearNo: 2, totalDue: 100.1, overdue: 0, nextDate: "2027-01-10" }),
  row({ enrollmentId: 1, yearNo: 1, current: false, totalDue: 200.2, overdue: 200.2, nextDate: "2026-12-20" }),
  row({ enrollmentId: 3, studentId: 2, name: "Bina", admissionNo: "KNC-2" }),
  row({ enrollmentId: 4, studentId: 3, name: "Chitra", admissionNo: "KNC-3", rollNo: null, batchId: 2, batchName: "2020-2023", current: false, yearNo: 3, totalDue: 50, overdue: 50, nextDate: "2026-12-01" }),
  row({ enrollmentId: 5, studentId: 4, name: "Divya", admissionNo: "KNC-4", rollNo: "R-4", totalDue: 70, nextDate: "2026-12-26" }),
];
const list = groupDues(
  rows,
  today,
  new Map([
    [1, extra({ promisedOn: "2026-12-24" })],
    [3, extra({ phones: [] })],
    [4, extra({ promisedOn: "2026-12-25" })],
  ]),
);
const names = (by: Parameters<typeof filterDues>[1]) => filterDues(list, by, today).map((x) => x.name);

describe("who has to pay", () => {
  it("shows each student once, the longest overdue first", () => {
    assert.deepEqual(list.map((x) => [x.name, x.totalDue, x.overdue, x.lateDays, x.payEnrollmentId, x.yearNo, x.current]), [
      ["Chitra", 50, 50, 24, 4, 3, false],
      ["Asha", 300.3, 200.2, 5, 1, 2, true],
      ["Divya", 70, 0, 0, 5, 1, true],
    ]);
  });
  it("filters", () => {
    assert.deepEqual(names({ show: "overdue" }), ["Chitra", "Asha"]);
    assert.deepEqual(names({ show: "promise" }), ["Asha"]);
    assert.deepEqual(names({ show: "nocontact" }), ["Chitra"]);
    assert.deepEqual(names({ q: "r-4" }), ["Divya"]);
    assert.deepEqual(names({ batchId: 1, yearNo: 2 }), ["Asha"]);
  });
  it("reads the filter from the address and leaves out what it does not know", () => {
    const f = readDuesFilter({ q: " as ", show: "x", batchId: "2", yearNo: "9", programmeId: "abc" }, list);
    assert.deepEqual(f, { q: "as", show: null, programmeId: null, yearNo: null, batchId: 2 });
    assert.equal(duesQuery(f), "q=as&batchId=2");
  });
  it("writes the Excel sheet", () => {
    const sheet = duesSheet({ college: "KNC", today, list });
    assert.equal(sheet.rows.length, 6);
    assert.deepEqual(sheet.rows[4], ["Asha", "R-1", "KNC-1", "GNM", "2nd Year", "2025-2028", 200.2, 5, 300.3, "", "24/12/2026", "Student: 99"]);
  });
});
