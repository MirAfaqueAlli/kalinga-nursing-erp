import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  batchSubjects,
  chooseStudents,
  countingRows,
  donePct,
  hoursOf,
  hoursSheet,
  hoursText,
  mainYear,
  readOldHours,
  sheetNotes,
  sheetParts,
  studentHours,
  subjectsSheet,
  sumByPart,
  sumOfBatch,
  yearPassedPct,
  type HourPart,
  type HourSubject,
  type HourTally,
  type SheetStudent,
} from "../hours-sheet-rules";

const theory: HourPart = { valueId: 1, code: "theory", label: "Theory", sortOrder: 1 };
const practical: HourPart = { valueId: 2, code: "practical", label: "Practical", sortOrder: 2 };
const parts = [practical, theory];
const tally = (x: Partial<HourTally>): HourTally => ({
  enrollmentId: 1,
  ccId: 10,
  componentId: 1,
  held: 0,
  attended: 0,
  before: 0,
  reason: null,
  ...x,
});

describe("hours of one part", () => {
  it("keeps missed apart from what is not held yet, and adds the old hours", () => {
    const x = hoursOf(40, { held: 10, attended: 8, before: 5 });
    assert.deepEqual([x.missed, x.done, x.left], [2, 13, 27]);
  });
  it("too many hours leave nothing to do, never less", () => {
    const x = hoursOf(10, { held: 15, attended: 15, before: 0 });
    assert.deepEqual([x.done, x.extra, x.left], [10, 5, 0]);
  });
  it("is 100% only when nothing is left", () => {
    assert.equal(donePct({ needed: 1000, left: 1 }), 99);
    assert.equal(donePct({ needed: 1000, left: 0 }), 100);
    assert.equal(donePct({ needed: 0, left: 0 }), null);
  });
});

describe("which rows count", () => {
  const studied = [
    { enrollmentId: 1, yearNo: 1 },
    { enrollmentId: 2, yearNo: 1 },
    { enrollmentId: 3, yearNo: 2 },
  ];
  const rows = [tally({ enrollmentId: 1 }), tally({ enrollmentId: 2 }), tally({ enrollmentId: 3 })];
  it("a year studied twice counts once, the last time", () => {
    assert.deepEqual(countingRows(rows, 1, studied).map((x) => x.enrollmentId), [2, 3]);
  });
  it("or the time being looked at", () => {
    assert.deepEqual(countingRows(rows, 1, studied, 1).map((x) => x.enrollmentId), [1, 3]);
  });
});

describe("a student's hours", () => {
  const subjects: HourSubject[] = [
    { ccId: 10, yearNo: 1, title: "Anatomy", needed: { 1: 40, 2: 10 } },
    { ccId: 11, yearNo: 1, title: "English", needed: { 1: 20 } },
  ];
  const own = studentHours({
    subjects,
    parts,
    studied: [{ enrollmentId: 1, yearNo: 1 }],
    tallies: [
      tally({ held: 6, attended: 4 }),
      tally({ componentId: 2, held: 12, attended: 12 }),
      tally({ ccId: 11, before: 3, reason: "Old register" }),
    ],
  });
  it("lists the parts in their order and leaves out what is neither needed nor done", () => {
    assert.deepEqual(own[0].parts.map((x) => x.part.label), ["Theory", "Practical"]);
    assert.deepEqual(own[1].parts.map((x) => x.part.label), ["Theory"]);
    assert.equal(own[1].parts[0].reason, "Old register");
  });
  it("hours too many in one part never fill another", () => {
    const { total, byPart } = sumByPart(own, parts);
    assert.equal(total.left, 36 + 0 + 17);
    assert.equal(byPart[0].hours.done, 7);
    assert.equal(byPart[1].hours.left, 0);
    assert.equal(total.done + total.left, total.needed);
    assert.equal(total.extra, 2);
  });
});

describe("a batch's sheet", () => {
  const person = (name: string, rollNo: string, held: number, attended: number): SheetStudent => {
    const x = studentHours({
      subjects: [{ ccId: 10, yearNo: 1, title: "Anatomy", needed: { 1: 40 } }],
      parts,
      studied: [{ enrollmentId: 1, yearNo: 1 }],
      tallies: [tally({ held, attended })],
    });
    return { studentId: Number(rollNo), yearNo: 1, name, rollNo, admissionNo: `A${rollNo}`, regNo: null, ...sumByPart(x, parts) };
  };
  const list = [person("C", "10", 6, 4), person("A", "2", 6, 6), person("B", "9", 6, 1)];
  it("goes by roll number, or by who missed the most", () => {
    assert.deepEqual(chooseStudents(list, "all").map((x) => x.rollNo), ["2", "9", "10"]);
    assert.deepEqual(chooseStudents(list, "missed").map((x) => x.name), ["B", "C"]);
  });
  const sum = [{ part: theory, needed: 40, held: 6 }];
  it("shows only parts somebody has, with what the batch was given", () => {
    assert.deepEqual(sheetParts(list, parts, sum).map((x) => [x.label, x.needed, x.held]), [["Theory", 40, 6]]);
  });
  it("keeps numbers as numbers in Excel, one per heading", () => {
    const sheet = hoursSheet({ college: "College", title: "B", period: "2026-27", notes: [], parts: sheetParts(list, parts, sum), students: list });
    const [heading, first] = sheet.rows.slice(-4);
    assert.equal(heading.length, first.length);
    assert.equal(first[heading.indexOf("All, missed")], 2);
  });
  it("says what is missing", () => {
    assert.equal(sheetNotes({ today: null, unmarked: 0, students: list }).unmarked, null);
    const notes = sheetNotes({ today: "2026-12-24", unmarked: 1, students: list });
    assert.match(notes.unmarked!, /^1 class is/);
    assert.doesNotMatch(notes.legend, /before the ERP|Extra/);
    const old = { ...list[0], total: hoursOf(10, { held: 0, attended: 0, before: 12 }) };
    assert.match(sheetNotes({ today: null, unmarked: 0, students: [old] }).legend, /before the ERP.*Extra/);
  });
});

describe("the subjects of a batch", () => {
  const student = (held: number, before = 0) =>
    studentHours({
      subjects: [
        { ccId: 10, yearNo: 1, title: "Anatomy", needed: { 1: 40 } },
        { ccId: 11, yearNo: 1, title: "English", needed: {} },
      ],
      parts,
      studied: [{ enrollmentId: 1, yearNo: 1 }],
      tallies: [tally({ held, attended: 1, before }), tally({ componentId: 2, held: 3 })],
    });
  // One came late, one brings old hours.
  const subjects = batchSubjects([student(12), student(2), student(12), student(12, 20), student(12)], parts);
  it("goes by what most students were given", () => {
    assert.deepEqual(subjects[0].parts, [
      { part: theory, needed: 40, held: 12, extra: 0, left: 28 },
      { part: practical, needed: 0, held: 0, extra: 3, left: 0 },
    ]);
    assert.deepEqual(subjects[1].parts, []);
  });
  it("adds up", () => {
    assert.deepEqual(sumOfBatch(subjects, parts).total, { needed: 40, held: 12, extra: 3, left: 28 });
  });
  it("is a row per part in Excel", () => {
    const rows = subjectsSheet({ college: "C", title: "B", period: "1st Year", notes: ["x"], subjects }).rows;
    assert.equal(rows.length, 3 + 1 + 2);
    assert.equal(rows[4].length, rows[3].length);
    assert.equal(rows[4][7], 30);
  });
  it("takes the year most students are in", () => {
    assert.equal(mainYear([{ yearNo: 1 }, { yearNo: 2 }, { yearNo: 2 }]), 2);
    assert.equal(mainYear([{ yearNo: 1 }, { yearNo: 2 }]), 2);
    assert.equal(mainYear([]), 1);
  });
});

describe("small things", () => {
  it("reads a box", () => {
    assert.deepEqual(readOldHours(" ", 40, "Theory"), { ok: true, hours: 0 });
    assert.deepEqual(readOldHours("12.5", 40, "Theory"), { ok: true, hours: 12.5 });
    assert.equal(readOldHours("-3", 40, "Theory").ok, false);
    assert.equal(readOldHours("41", 40, "Theory").ok, false);
  });
  it("writes hours", () => {
    assert.equal(hoursText(1350), "1,350");
    assert.equal(hoursText(4.5), "4.5");
  });
  it("knows how much of the year has passed", () => {
    const year = { startDate: "2026-01-01", endDate: "2027-01-01" };
    assert.equal(yearPassedPct(year, "2026-07-02"), 50);
    assert.equal(yearPassedPct(year, "2027-02-01"), null);
    assert.equal(yearPassedPct(null, "2026-02-01"), null);
  });
});
