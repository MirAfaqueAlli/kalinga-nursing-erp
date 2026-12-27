import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { cameToCollege, registerMonths, registerSheet } from "../attendance-register-rules";
import { readXlsx } from "../import/spreadsheet";
import { columnName, writeXlsx } from "../xlsx-write";

describe("registerMonths", () => {
  it("goes back to the batch's first month", () => {
    assert.deepEqual(registerMonths("2026-11", "2027-01", "2026-12"), ["2027-01", "2026-12", "2026-11"]);
  });
  it("keeps the open month in the list", () => {
    assert.deepEqual(registerMonths("2026-12", "2026-12", "2026-10"), ["2026-12", "2026-10"]);
    assert.deepEqual(registerMonths(null, "2026-12", "2026-12"), ["2026-12"]);
  });
});

describe("cameToCollege", () => {
  it("needs one class attended", () => {
    assert.equal(cameToCollege(["absent", "present"]), true);
    assert.equal(cameToCollege(["on_duty"]), true);
    assert.equal(cameToCollege(["absent", "leave"]), false);
    assert.equal(cameToCollege([]), false);
  });
  it("says nothing of who was at the hospital instead", () => {
    assert.equal(cameToCollege(["hospital_duty", "hospital_duty"]), null);
    assert.equal(cameToCollege(["hospital_duty", "present"]), true);
    assert.equal(cameToCollege(["hospital_duty", "absent"]), false);
  });
});

describe("the Excel sheet", () => {
  const sheet = registerSheet({
    college: "A & B <College>",
    title: "GNM, 1st Year",
    month: "December 2026",
    days: [
      { date: "2026-12-01", off: null, open: 1, came: 1 },
      { date: "2026-12-06", off: "Sunday", open: 0, came: null },
      { date: "2026-12-07", off: null, open: 0, came: null },
    ],
    students: [
      {
        name: 'Asha "A" Das', rollNo: "007", admissionNo: "ADM-1", regNo: null,
        cells: [{ text: "3/4", tone: "some" }, null, null],
        held: 4, attended: 3, absent: 1, leave: 0, percentage: 75,
      },
    ],
  });
  it("can be read back with every cell in its place", () => {
    const rows = readXlsx(writeXlsx(sheet));
    assert.equal(rows[0][0], "A & B <College>");
    assert.deepEqual(rows[3], ["Roll no.", "Admission no.", "Registration no.", "Student", "1!", "6", "7", "Classes", "Attended", "Absent", "Leave", "%"]);
    assert.deepEqual(rows[4], ["007", "ADM-1", "", 'Asha "A" Das', "3/4", "-", "", "4", "3", "1", "0", "75"]);
    assert.deepEqual(rows[5], ["", "", "", "Students present", "1"]);
  });
  it("names columns past Z", () => {
    assert.deepEqual([0, 25, 26, 40, 701, 702].map(columnName), ["A", "Z", "AA", "AO", "ZZ", "AAA"]);
  });
});
