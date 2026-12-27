import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { doubleRolls, examRollError, marksLate, markText, paperSummary, pastedMarks, pastedTable, readMark, resultLine, sameMark, totalDoubt } from "@/lib/exam-marks-rules";

const paper = { maxMarks: 25, passMarks: 13 };

describe("typing marks", () => {
  it("reads a box", () => {
    assert.deepEqual(readMark("20", paper), { outcome: "pass", error: null });
    assert.deepEqual(readMark("12.5", paper), { outcome: "fail", error: null });
    assert.deepEqual(readMark("ab", paper), { outcome: "absent", error: null });
    assert.deepEqual(readMark("", paper), { outcome: "pending", error: null });
    assert.match(readMark("26", paper).error ?? "", /more than/);
    assert.match(readMark("x", paper).error ?? "", /not a valid/);
  });
  it("knows what changed", () => {
    assert.equal(markText({ marks: 12.5, absent: false }), "12.5");
    assert.equal(markText({ marks: null, absent: true }), "AB");
    assert.equal(markText({ marks: null, absent: false }), "");
    assert.ok(sameMark("7", "07.0"));
    assert.ok(sameMark("a", "AB"));
    assert.ok(sameMark(" ", ""));
    assert.ok(!sameMark("0", ""));
    assert.ok(!sameMark("AB", ""));
  });
  it("takes a column from Excel", () => {
    assert.equal(pastedMarks("20"), null);
    assert.equal(pastedMarks("20\n"), null);
    assert.deepEqual(pastedMarks("20\r\n\r\nAB\tx\r\n"), ["20", "", "AB"]);
  });
});

describe("marksLate", () => {
  it("takes papers that are over and not submitted", () => {
    const p = (examDate: string | null, lockedAt: string | null = null) => ({ examDate, lockedAt });
    assert.deepEqual(marksLate([p("2027-03-09"), p("2027-03-10"), p("2027-03-11"), p(null), p("2027-03-01", "x")], "2027-03-10"), [p("2027-03-09"), p("2027-03-10")]);
  });
});

describe("the result of a board", () => {
  it("reads a table from Excel", () => {
    assert.deepEqual(pastedTable("G1\t69\t66\r\nG2\tAB\t 70 \r\n"), [["G1", "69", "66"], ["G2", "AB", "70"]]);
    assert.deepEqual(pastedTable("69\t66"), [["69", "66"]]);
    assert.equal(pastedTable("69"), null);
  });
  it("checks exam roll numbers", () => {
    assert.equal(examRollError(""), null);
    assert.equal(examRollError("15GS/13-40"), null);
    assert.ok(examRollError("<b>"));
    assert.ok(examRollError("1".repeat(41)));
    assert.deepEqual([...doubleRolls([{ enrollmentId: 1, roll: "g1" }, { enrollmentId: 2, roll: " G1 " }, { enrollmentId: 3, roll: "" }, { enrollmentId: 4, roll: "" }])], [1, 2]);
  });
  it("doubts a total that does not fit the internal marks", () => {
    assert.equal(totalDoubt(69, 20, 75), null);
    assert.equal(totalDoubt(69, null, 75), null);
    assert.match(totalDoubt(15, 20, 75)!, /Less than/);
    assert.match(totalDoubt(98, 20, 75)!, /Too much/);
  });
});

describe("results", () => {
  const r = { status: "pass", total: 125, max: 150, pct: 83.33, failedPapers: 0, withheld: false };
  it("says a result in one line", () => {
    assert.equal(resultLine(r), "125 of 150, 83.33%. Passed.");
    assert.equal(resultLine({ ...r, status: "fail", failedPapers: 1 }), "125 of 150, 83.33%. 1 paper not passed.");
    assert.match(resultLine({ ...r, withheld: true }), /on hold/);
    assert.match(resultLine({ ...r, status: "absent" }), /absent/);
    assert.match(resultLine({ ...r, status: "not_permitted" }), /not permitted/);
  });
  it("sums up a subject", () => {
    const c = (marks: number | null, outcome: "pass" | "fail" | "absent" | "pending") => ({ marks, absent: outcome === "absent", outcome });
    assert.deepEqual(paperSummary([c(20, "pass"), c(11, "fail"), c(null, "absent"), c(null, "pending"), undefined]), { average: 15.5, notPassed: 2 });
    assert.deepEqual(paperSummary([]), { average: null, notPassed: 0 });
  });
});
