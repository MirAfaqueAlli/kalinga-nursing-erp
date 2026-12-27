import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  clock,
  clockSpan,
  dayNotes,
  endOf,
  examDays,
  examStage,
  inOrder,
  internalPartOf,
  looksFinal,
  NO_DAYS,
  paperClashes,
  paperError,
  paperId,
  scheduleChanges,
  shortList,
  spreadDates,
  withInternalMarks,
  type BatchDays,
  type DraftPaper,
} from "@/lib/exam-schedule-rules";

describe("a total with internal marks", () => {
  const parts = [
    { examTypeId: 1, name: "Internal Assessment", max: 25, pass: 13 },
    { examTypeId: 4, name: "University / Council Theory", max: 75, pass: 38 },
    { examTypeId: 8, name: "Internal Assessment (Practical)", max: 50, pass: 25 },
    { examTypeId: 5, name: "University / Council Practical", max: 50, pass: 25 },
  ];
  it("finds the internal part of a paper", () => {
    assert.equal(internalPartOf(parts, 4)?.examTypeId, 1);
    assert.equal(internalPartOf(parts, 5)?.examTypeId, 8);
    assert.equal(internalPartOf(parts, 1), null);
    assert.equal(internalPartOf(parts, 8), null);
    assert.equal(internalPartOf(parts, 2), null);
    assert.equal(internalPartOf(parts.slice(1), 4), null);
  });
  it("adds the marks", () => {
    assert.deepEqual(withInternalMarks(parts[1], parts[0]), { max: 100, pass: 50 });
    assert.deepEqual(withInternalMarks(parts[3], parts[2]), { max: 100, pass: 50 });
    assert.deepEqual(withInternalMarks({ max: 75, pass: 30 }, { max: 25, pass: 10 }), { max: 100, pass: 40 });
    assert.deepEqual(withInternalMarks({ max: 75, pass: 23 }, { max: 25, pass: 8 }), { max: 100, pass: 30 });
    assert.deepEqual(withInternalMarks({ max: 75, pass: 38 }, { max: 25, pass: 0 }), { max: 100, pass: 50 });
    assert.deepEqual(withInternalMarks({ max: 75, pass: 0 }, { max: 25, pass: 0 }), { max: 100, pass: 0 });
  });
});

const p = (over: Partial<DraftPaper> = {}): DraftPaper => ({
  offeringId: 1,
  examTypeId: 2,
  date: "2027-03-10",
  start: "10:00",
  end: "13:00",
  max: "75",
  pass: "38",
  ...over,
});
// 2027-03-14 is a Sunday.
const days: BatchDays = {
  off: [{ title: "Holi", from: "2027-03-12", to: "2027-03-12" }],
  duty: { "2027-03-15": 40, "2027-03-16": 12 },
  students: 40,
  others: [{ label: "Unit Test, English", date: "2027-03-11", start: "11:00", end: "12:00" }],
};

describe("a paper of a schedule", () => {
  it("may be half empty in a draft, not when published", () => {
    const empty = p({ date: "", start: "", end: "", max: "", pass: "" });
    assert.equal(paperError(empty, false), null);
    assert.equal(paperError(empty, true), "Date missing");
    assert.equal(paperError(p({ end: "" }), true), "Time missing");
    assert.equal(paperError(p({ max: "" }), true), "Full marks missing");
    assert.equal(paperError(p({ pass: "" }), true), "Pass marks missing");
    assert.equal(paperError(p(), true), null);
    assert.equal(paperError(p({ pass: "0" }), true), null);
  });
  it("refuses what can't be right, in a draft too", () => {
    assert.equal(paperError(p({ date: "2027-02-30" }), false), "Wrong date");
    assert.equal(paperError(p({ end: "09:00" }), false), "Ends before it starts");
    assert.equal(paperError(p({ start: "05:00", end: "16:00" }), false), "Longer than 10 hours");
    assert.equal(paperError(p({ max: "7.5" }), false), "Full marks: whole number");
    assert.equal(paperError(p({ max: "0" }), false), "Full marks can't be 0");
    assert.equal(paperError(p({ pass: "80" }), false), "Pass marks above full marks");
  });
  it("finds two papers at the same time, in this exam and in others", () => {
    const label = (x: DraftPaper) => `subject ${x.offeringId}`;
    const a = p();
    const b = p({ offeringId: 2, start: "12:30", end: "14:00" });
    const c = p({ offeringId: 3, start: "13:00", end: "14:00" });
    const d = p({ offeringId: 4, date: "2027-03-11" });
    const hits = paperClashes([a, b, c, d], days.others, label);
    assert.equal(hits.get(paperId(a)), "Same time as subject 2");
    assert.equal(hits.get(paperId(b)), "Same time as subject 1");
    assert.equal(hits.get(paperId(c)), "Same time as subject 2");
    assert.equal(hits.get(paperId(d)), "Same time as Unit Test, English");
    assert.equal(paperClashes([a, c], [], label).size, 0);
    assert.equal(paperClashes([a, p({ offeringId: 2, start: "", end: "" })], [], label).size, 0);
  });
});

describe("days", () => {
  it("names holidays, Sundays, hospital duty and days gone by", () => {
    assert.deepEqual(dayNotes("2027-03-12", days, "2027-01-01"), ["Holi"]);
    assert.deepEqual(dayNotes("2027-03-14", days, "2027-01-01"), ["Sunday"]);
    assert.deepEqual(dayNotes("2027-03-15", days, "2027-01-01"), ["Hospital duty"]);
    assert.deepEqual(dayNotes("2027-03-16", days, "2027-01-01"), ["12 of 40 students on hospital duty"]);
    assert.deepEqual(dayNotes("2027-03-10", days, "2027-03-11"), ["This day is over"]);
    assert.deepEqual(dayNotes("2027-03-10", days, "2027-01-01"), []);
    assert.deepEqual(dayNotes("", days, "2027-01-01"), []);
  });
  it("spreads papers over free days", () => {
    assert.deepEqual(spreadDates("2027-03-10", 1, 4, days), ["2027-03-10", "2027-03-11", "2027-03-13", "2027-03-17"]);
    assert.deepEqual(spreadDates("2027-03-10", 2, 3, NO_DAYS), ["2027-03-10", "2027-03-12", "2027-03-15"]);
    assert.deepEqual(spreadDates("", 1, 3, days), []);
  });
  it("takes the first and last day from the papers", () => {
    assert.deepEqual(examDays(["2027-03-12", null, "2027-03-10"]), { startDate: "2027-03-10", endDate: "2027-03-12" });
    assert.deepEqual(examDays([null]), { startDate: null, endDate: null });
  });
});

describe("times", () => {
  it("shows them as people say them", () => {
    assert.equal(clock("00:05:00"), "12:05 am");
    assert.equal(clock("12:00"), "12:00 pm");
    assert.equal(clockSpan("10:00", 180), "10:00 am – 1:00 pm");
    assert.equal(clockSpan("10:00", 0), "10:00 am");
    assert.equal(endOf("23:00", 90), "");
  });
});

describe("scheduleChanges", () => {
  const at = (key: string, date: string | null, start = "10:00", minutes = 180) => ({ key, label: `Paper ${key}`, date, start, minutes });
  it("tells moved, new and removed papers, and nothing else", () => {
    const before = [at("1", "2027-03-10"), at("2", "2027-03-11"), at("3", "2027-03-12")];
    const after = [at("1", "2027-03-10"), at("2", "2027-03-15"), at("4", "2027-03-16", "14:00", 60)];
    assert.deepEqual(scheduleChanges(before, after).map((x) => x.text), [
      "Paper 2: now 15/03/2027, 10:00 am – 1:00 pm",
      "New: Paper 4, 16/03/2027, 2:00 pm – 3:00 pm",
      "Paper 3: taken out",
    ]);
    assert.deepEqual(scheduleChanges(before, before), []);
  });
  it("keeps a message short", () => {
    assert.equal(shortList(["a", "b", "c"]), "a; b; c");
    assert.equal(shortList(["a", "b", "c", "d", "e"]), "a; b; c; and 2 more");
  });
});

describe("examStage", () => {
  const e = { status: "scheduled", startDate: "2027-03-10", endDate: "2027-03-20", papers: 5, lockedPapers: 0 };
  it("follows the dates", () => {
    assert.equal(examStage(e, "2027-03-09"), "coming");
    assert.equal(examStage(e, "2027-03-10"), "now");
    assert.equal(examStage({ ...e, status: "ongoing" }, "2027-03-21"), "marks");
    assert.equal(examStage({ ...e, status: "draft" }, "2027-03-21"), "draft");
    assert.equal(examStage({ ...e, startDate: null, endDate: null }, "2027-03-21"), "coming");
  });
  it("suggests which types are final exams", () => {
    assert.equal(looksFinal("University / Council Theory"), true);
    assert.equal(looksFinal("Internal Assessment (Practical)"), false);
    assert.equal(looksFinal("Unit Test"), false);
  });
});

describe("inOrder", () => {
  it("goes by date and time, with papers without a date last", () => {
    const at = (examDate: string | null, startTime: string | null) => ({ examDate, startTime });
    const list = [at(null, null), at("2027-03-12", "10:00"), at("2027-03-11", "14:00"), at("2027-03-11", "10:00")];
    assert.deepEqual(list.sort(inOrder).map((x) => `${x.examDate} ${x.startTime}`), ["2027-03-11 10:00", "2027-03-11 14:00", "2027-03-12 10:00", "null null"]);
  });
});
