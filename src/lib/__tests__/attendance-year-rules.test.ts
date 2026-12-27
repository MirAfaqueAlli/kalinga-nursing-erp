import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { yearCell, yearColumns, yearNotes, yearSheet, type YearParts } from "../attendance-year-rules";
import { readXlsx } from "../import/spreadsheet";
import { writeXlsx } from "../xlsx-write";

const bucket = (held: number, attended: number) => ({
  classesHeld: held,
  classesAttended: attended,
  percentage: held > 0 ? Math.round((attended / held) * 10000) / 100 : null,
});
const parts = (offeringId: number, theory: [number, number], practical: [number, number]): YearParts => ({
  offeringId,
  theory: bucket(...theory),
  practical: bucket(...practical),
});
const min = { theory: 80, practical: 75 };

describe("yearColumns", () => {
  const subject = (offeringId: number, planned: Array<"theory" | "practical">) => ({ offeringId, title: `S${offeringId}`, planned, open: 0 });
  const names = (list: ReturnType<typeof yearColumns>) => list.map((x) => `${x.offeringId}-${x.part}`);
  it("has one column for a subject without practical", () => {
    assert.deepEqual(names(yearColumns([subject(1, ["theory"])], [{ parts: [parts(1, [3, 3], [0, 0])] }])), ["1-theory"]);
  });
  it("shows a part of the syllabus before its first class", () => {
    assert.deepEqual(names(yearColumns([subject(1, ["theory", "practical"])], [])), ["1-theory", "1-practical"]);
  });
  it("shows a part that had a class though the syllabus has no hours for it", () => {
    assert.deepEqual(names(yearColumns([subject(1, ["theory"])], [{ parts: [] }, { parts: [parts(1, [0, 0], [1, 0])] }])), ["1-theory", "1-practical"]);
  });
  it("never leaves a subject out", () => {
    assert.deepEqual(names(yearColumns([subject(1, []), subject(2, ["practical"])], [])), ["1-theory", "2-practical"]);
  });
});

describe("yearCell", () => {
  const cell = (part: "theory" | "practical", x: YearParts) => yearCell([x], { offeringId: 1, part }, min, 5);
  it("is low below the minimum of its part", () => {
    assert.equal(cell("theory", parts(1, [10, 7], [0, 0])).tone, "low");
    assert.equal(cell("theory", parts(1, [10, 8], [0, 0])).tone, null);
    assert.equal(cell("practical", parts(1, [0, 0], [100, 76])).tone, null);
  });
  it("is early while there are too few classes", () => {
    assert.equal(cell("theory", parts(1, [4, 0], [0, 0])).tone, "early");
    assert.equal(cell("theory", parts(1, [5, 0], [0, 0])).tone, "low");
  });
  it("is empty without a class or for another subject", () => {
    assert.equal(cell("practical", parts(1, [4, 4], [0, 0])).percentage, null);
    assert.equal(cell("theory", parts(2, [4, 4], [0, 0])).percentage, null);
  });
});

describe("yearNotes", () => {
  const base = { today: null, unmarked: 0, lowLabel: "Below 80%", lowAfter: 5, hasEarly: false, hasPractical: false };
  it("says only what is on the sheet", () => {
    const x = yearNotes(base);
    assert.equal(x.upTo, null);
    assert.equal(x.unmarked, null);
    assert.equal(x.legend, "Red: below 80%. –: no class counted yet.");
  });
  it("warns of classes not marked", () => {
    assert.match(yearNotes({ ...base, unmarked: 1 }).unmarked!, /^1 class is not marked yet/);
    assert.match(yearNotes({ ...base, unmarked: 3 }).unmarked!, /^3 classes are not marked yet/);
  });
});

describe("yearSheet", () => {
  it("keeps numbers as numbers and an empty cell without a class", () => {
    const columns = yearColumns([{ offeringId: 1, title: "Anatomy & Physiology", planned: ["theory", "practical"], open: 0 }], []);
    const own = [parts(1, [10, 7], [0, 0])];
    const sheet = yearSheet({
      college: "College",
      title: "GNM, 1st Year",
      year: "2026-27",
      notes: ["Counted up to 24/12/2026."],
      lowLabel: "Below 80%",
      columns,
      students: [
        {
          name: "Asha Das", rollNo: "007", admissionNo: "ADM-1", regNo: null,
          cells: columns.map((c) => yearCell(own, c, min, 5)), overall: 70, lowSubjects: 1,
        },
      ],
    });
    const rows = readXlsx(writeXlsx(sheet));
    assert.equal(rows[2][0], "Counted up to 24/12/2026.");
    assert.deepEqual(rows[3], ["Roll no.", "Admission no.", "Registration no.", "Student", "Anatomy & Physiology, theory %", "Anatomy & Physiology, practical %", "Overall %", "Subjects below 80%"]);
    assert.deepEqual(rows[4], ["007", "ADM-1", "", "Asha Das", "70", "", "70", "1"]);
    assert.deepEqual(sheet.freeze, { rows: 4, columns: 4 });
  });
});
