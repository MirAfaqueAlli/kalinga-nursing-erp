import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { readXlsx } from "../import/spreadsheet";
import { cellKey, enteredFor, enteredFrom, oldHoursColumns, oldHoursSheet, readOldHoursSheet, sinceText, type OldCell, type OldStudent, type OldSubject } from "../old-hours-rules";
import { writeXlsx } from "../xlsx-write";

const cell = (typed: number, more: Partial<OldCell> = {}): OldCell => ({ typed, counted: 0, reason: null, by: null, on: null, ...more });
const person = (studentId: number, name: string, cells: OldStudent["cells"] = {}): OldStudent => ({
  studentId,
  name,
  rollNo: `R-${studentId}`,
  admissionNo: `00${studentId}`,
  cells,
});
const subjects: OldSubject[] = [
  { ccId: 10, title: "Anatomy", parts: [{ componentId: 1, label: "Theory", needed: 60, since: null }, { componentId: 2, label: "Practical", needed: 20, since: "2026-11-13" }] },
  { ccId: 11, title: "English", parts: [{ componentId: 1, label: "Theory", needed: 40, since: null }] },
];
const students = [person(1, "Asha Rao", { [cellKey(10, 1)]: cell(35) }), person(2, "Bina Das")];
const p = { subjects, students, year: "1st Year" };
// As downloaded before the Roll No. was the one number.
const HEAD = ["Admission no.", "Roll no.", "Name", "Anatomy: Theory (60 h)", "Anatomy: Practical (20 h)", "English: Theory (40 h)"];
const read = (rows: string[][]) => readOldHoursSheet(rows, p);
const problems = (rows: string[][]) => {
  const x = read(rows);
  assert.ok(x.ok);
  return x.problems;
};

describe("old hours", () => {
  it("says from which day not to type", () => {
    const part = (label: string, since: string | null) => ({ componentId: 1, label, needed: 1, since });
    assert.equal(sinceText([part("Theory", null)]), null);
    assert.match(sinceText([part("Theory", "2026-11-13"), part("Practical", "2026-11-13")])!, /starts on 13\/11\/2026\. Type only/);
    assert.match(sinceText([part("Theory", "2026-11-13"), part("Practical", null)])!, /13\/11\/2026 \(Theory\)\./);
    assert.match(sinceText([part("Theory", "2026-11-13"), part("Clinical", "2026-11-02")])!, /02\/11\/2026 \(Clinical\) and 13\/11\/2026 \(Theory\)/);
  });
  it("says who has hours and where they came from", () => {
    const by = { reason: "Old register", by: "office", on: "2026-12-01" };
    const list = [
      person(1, "A", { [cellKey(10, 1)]: cell(5, by), [cellKey(10, 2)]: cell(6, by) }),
      person(2, "A", { [cellKey(10, 1)]: cell(5, by) }),
      person(3, "C", { [cellKey(10, 1)]: cell(5, { ...by, reason: "Letter", on: "2026-12-05" }) }),
      person(4, "D", { [cellKey(10, 1)]: cell(0, { counted: 9 }) }),
    ];
    assert.equal(enteredFor(list, 10, 1), 3);
    assert.deepEqual(enteredFrom(subjects[0], list).map((x) => [x.reason, x.names]), [["Letter", ["C"]], ["Old register", ["A", "A"]]]);
  });
  it("tells two subjects of one name apart", () => {
    assert.deepEqual(oldHoursColumns([subjects[1], { ...subjects[1], ccId: 12 }]).map((c) => c.head), ["English: Theory (40 h)", "English: Theory #2 (40 h)"]);
  });
});

describe("the old hours sheet", () => {
  it("comes back as it was written, with nothing new", () => {
    const rows = readXlsx(writeXlsx(oldHoursSheet({ title: "Old hours", subjects, students })));
    assert.equal(rows[2][3], "13/11/2026");
    assert.deepEqual(rows[3], ["Roll no.", ...HEAD.slice(2)]);
    assert.equal(rows[4][0], "R-1");
    assert.deepEqual(read(rows), { ok: true, entries: [], problems: [], same: 1 });
  });
  it("reads only what differs; an empty box changes nothing, a 0 takes hours away", () => {
    assert.deepEqual(read([HEAD, ["001", "", "Asha Rao", "", "12.5", "40.100000000000001"].map((x) => x.replace("40.1", "4.1")), ["002", "", "", "10", "", ""], [], ["", "", ""]]), {
      ok: true,
      entries: [
        { studentId: 1, ccId: 10, componentId: 2, text: "12.5", was: 0 },
        { studentId: 1, ccId: 11, componentId: 1, text: "4.1", was: 0 },
        { studentId: 2, ccId: 10, componentId: 1, text: "10", was: 0 },
      ],
      problems: [],
      same: 0,
    });
    const zero = read([HEAD, ["001", "", "Asha Rao", "0"]]);
    assert.deepEqual(zero.ok && zero.entries, [{ studentId: 1, ccId: 10, componentId: 1, text: "0", was: 35 }]);
  });
  it("finds the student by the roll no., or by the number shown for one without it", () => {
    const x = readOldHoursSheet([["Roll no.", "Name", HEAD[5]], ["r-2", "Bina Das", "8"], ["009", "Chitra", "3"]], { ...p, students: [...students, { ...person(9, "Chitra"), rollNo: null }] });
    assert.deepEqual(x.ok && [x.problems, x.entries.map((e) => [e.studentId, e.text])], [[], [[2, "8"], [9, "3"]]]);
    assert.equal(read([["Roll no.", "Name", HEAD[5]], ["001", "Asha Rao", "8"]]).ok, false);
  });
  it("finds columns in another order and with other hours in brackets", () => {
    const x = read([["Name", "english:  theory (50 h)", "Admission no."], ["Bina Das", "8", "002"]]);
    assert.deepEqual(x.ok && x.entries, [{ studentId: 2, ccId: 11, componentId: 1, text: "8", was: 0 }]);
  });
  it("names every mistake with its row", () => {
    assert.deepEqual(problems([HEAD, ["001", "", "Bina Das", "5"], ["002", "", "Bina Das", "61", "x"], ["002", "", "Bina Das", "1"], ["9", "", "Zed", "1"], ["", "", "", "3"]]), [
      "Row 2: 001 is Asha Rao, but the sheet says Bina Das.",
      "Row 3, Bina Das, Anatomy: Theory has only 60 hours, not 61.",
      "Row 3, Bina Das, Anatomy: “x” is not a number of hours.",
      "Row 4: Bina Das is there twice.",
      "Row 5: 9 (Zed) is not in 1st Year of this batch.",
      "Row 6 has no roll no.",
    ]);
  });
  it("does not pass over hours in a column it doesn't know", () => {
    assert.deepEqual(problems([[...HEAD, "Physics", "", "Notes"], ["002", "", "Bina Das", "1", "", "", "7", "8", ""]]), [
      "The column “Physics” is not a subject of 1st Year.",
      "Column 8 has hours but no subject above it.",
    ]);
    assert.deepEqual(problems([[...HEAD, HEAD[3]], ["002", "", "Bina Das", "1"]]), ["The column “Anatomy: Theory (60 h)” is there twice."]);
  });
  it("refuses another file, year or batch", () => {
    assert.equal(read([["Hello"]]).ok, false);
    assert.equal(read([["Admission no.", "Physics: Theory (3 h)"], ["001", "2"]]).ok, false);
    assert.equal(read([HEAD, ["77", "", "Zed", "1"]]).ok, false);
  });
});
