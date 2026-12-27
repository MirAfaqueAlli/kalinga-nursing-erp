import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { daysUntil, dutyChanges, lastMarks, markCell, marksSheet, nextPaper, resultsSheet, resultWord, ticketStateOf, timetableSheet, type SheetResult } from "@/lib/exam-paper-rules";

const about = { college: "College", exam: "Unit Test 1", batch: "BSN 2026" };
const paper = { scheduleId: 1, courseCode: "BSN101", courseTitle: "Fundamentals", componentLabel: "Unit Test", maxMarks: 25, passMarks: 13 };
const who = { rollNo: "2026-001", admissionNo: "A1", name: "Asha" };

describe("hall tickets and duties", () => {
  it("names the state of a ticket", () => {
    assert.equal(ticketStateOf({ ticketId: null, isEligible: false }), "open");
    assert.equal(ticketStateOf({ ticketId: 1, isEligible: false }), "held");
    assert.equal(ticketStateOf({ ticketId: 1, isEligible: true }), "given");
  });
  it("says what a student had last time", () => {
    assert.equal(lastMarks(20, false, false), "20");
    assert.equal(lastMarks(null, true, false), "AB");
    assert.equal(lastMarks(null, false, true), "Not permitted");
    assert.equal(lastMarks(null, false, false), "–");
  });
  it("finds who comes, changes role or goes", () => {
    const d = (staffId: number, role = "invigilator") => ({ staffId, role });
    assert.deepEqual(dutyChanges([d(1), d(2), d(3)], [d(1), d(2, "chief"), d(4)]), { put: [d(2, "chief"), d(4)], off: [3] });
    assert.deepEqual(dutyChanges([d(1)], [d(1)]), { put: [], off: [] });
  });
});

describe("the student's next paper", () => {
  const p = (examDate: string | null, startTime: string | null) => ({ examDate, startTime, durationMin: 60 });
  it("skips papers that are over, also today", () => {
    const list = [p("2027-03-12", "10:00"), p("2027-03-10", "09:00"), p("2027-03-10", "14:00"), p(null, null)];
    assert.equal(nextPaper(list, "2027-03-10", 9 * 60 + 30), list[1]);
    assert.equal(nextPaper(list, "2027-03-10", 10 * 60), list[2]);
    assert.equal(nextPaper(list, "2027-03-11", 0), list[0]);
    assert.equal(nextPaper(list, "2027-03-13", 0), null);
  });
  it("counts the days", () => {
    assert.equal(daysUntil("2027-03-10", "2027-03-10"), "Today");
    assert.equal(daysUntil("2027-03-01", "2027-02-28"), "Tomorrow");
    assert.equal(daysUntil("2027-03-15", "2027-03-10"), "In 5 days");
  });
});

describe("Excel files", () => {
  const row = (x: Partial<SheetResult>): SheetResult => ({ ...who, marks: {}, total: 0, max: 25, pct: 0, grade: null, failedPapers: 0, pendingPapers: 0, status: "pass", withheldAt: null, examRoll: null, ...x });
  it("keeps marks as numbers and AB as a text", () => {
    assert.equal(markCell({ marks: 12.5, absent: false }), 12.5);
    assert.equal(markCell({ marks: null, absent: true }), "AB");
    assert.equal(markCell(undefined), null);
  });
  it("writes the timetable and the marks list", () => {
    const t = timetableSheet({ ...about, papers: [{ ...paper, examDate: "2027-03-10", startTime: "10:00", durationMin: 60, internalPart: null }] });
    assert.deepEqual(t.rows[3], ["10/03/2027", "10:00 am – 11:00 am", "BSN101", "Fundamentals", "Unit Test", 25, 13]);
    // Of a total with internal marks only the written paper is on the timetable.
    const board = timetableSheet({ ...about, papers: [{ ...paper, maxMarks: 100, passMarks: 50, examDate: "2027-03-10", startTime: "10:00", durationMin: 60, internalPart: { max: 25 } }] });
    assert.deepEqual(board.rows[3].slice(5), [75, null]);
    const m = marksSheet({ ...about, paper, rows: [{ ...who, marks: null, absent: true, remarks: null }] });
    assert.deepEqual(m.rows[4], ["2026-001", "A1", "Asha", "AB", null]);
  });
  it("writes the results", () => {
    const s = resultsSheet({
      ...about,
      papers: [paper],
      several: false,
      rows: [
        row({ marks: { 1: { marks: 20, absent: false, outcome: "pass" } }, total: 20, pct: 80, grade: "A" }),
        row({ pendingPapers: 1 }),
        row({ status: "not_permitted" }),
      ],
    });
    assert.equal(s.rows[2][3], "Fundamentals (25)");
    assert.deepEqual(s.rows[3].slice(3), [20, 20, 25, 80, "A", "Pass"]);
    assert.deepEqual(s.rows[4].slice(3), [null, 0, null, null, null, "1 mark missing"]);
    assert.deepEqual(s.rows[5].slice(3), [null, null, null, null, null, "Not permitted"]);
    const rolls = resultsSheet({ ...about, papers: [paper], several: false, rows: [row({ examRoll: "15GS1" }), row({})] });
    assert.deepEqual(rolls.rows.slice(2).map((x) => x[3]), ["Exam roll no.", "15GS1", null]);
    assert.equal(resultWord({ status: "fail", failedPapers: 2, pendingPapers: 0, withheldAt: "x" }), "2 not passed, on hold");
  });
});
