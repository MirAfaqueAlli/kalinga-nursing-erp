import assert from "node:assert/strict";
import { test } from "node:test";

import { daysFromTo, isGnm, readTypedDate, recordDateError, recordParts, studyLeaveText } from "@/lib/student-record-rules";

test("GNM has two parts in its last year, B.Sc has none", () => {
  assert.deepEqual(recordParts({ name: "GNM", years: 3 }).map((p) => p.label), ["1st year", "2nd year", "3rd year, Part-I", "3rd year, Part-II"]);
  assert.deepEqual(recordParts({ name: "BSC Nursing", years: 4 }).map((p) => p.label), ["1st year", "2nd year", "3rd year", "4th year"]);
  assert.equal(isGnm("General Nursing and Midwifery"), true);
});

test("dates are read as they are written in India and in Excel", () => {
  assert.equal(readTypedDate("6/11/2018"), "2018-11-06");
  assert.equal(readTypedDate("06.11.2018"), "2018-11-06");
  assert.equal(readTypedDate("2018-11-06"), "2018-11-06");
  assert.equal(readTypedDate("  "), "");
  assert.equal(readTypedDate("next week"), "next week");
});

test("a date in the future or before the admission is refused", () => {
  const p = { admittedOn: "2026-08-01", today: "2026-12-25" };
  assert.equal(recordDateError("", p), null);
  assert.equal(recordDateError("2026-12-25", p), null);
  assert.equal(recordDateError("2026-12-26", p), "Still to come");
  assert.match(recordDateError("2026-07-31", p) ?? "", /Before the admission/);
  assert.match(recordDateError("next week", p) ?? "", /Not a date/);
  assert.equal(recordDateError("2020-01-01", { admittedOn: null, today: p.today }), null);
});

test("study leave counts both days", () => {
  assert.equal(daysFromTo("2017-02-21", "2017-02-28"), 8);
  assert.equal(studyLeaveText({ from: "2017-02-21", to: "2017-02-28" }), "21/02/2017 to 28/02/2017 (8 days)");
  assert.equal(studyLeaveText({ from: "2017-02-21", to: "2017-02-21" }), "21/02/2017 (1 day)");
});
