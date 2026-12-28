import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { YearSpan } from "../academic-year-rules";
import { canCopyLeave, canSkip, firstLines, type StepFacts, type StepId, stepsDone, switchWarnings, yearSteps } from "../year-steps-rules";

const y2026: YearSpan = { ayId: 1, label: "2026-27", startDate: "2026-08-04", endDate: "2027-08-03", isCurrent: true };
const y2027: YearSpan = { ayId: 2, label: "2027-28", startDate: "2027-08-04", endDate: "2028-08-03", isCurrent: false };

const good = { subjects: 8, teachersMissing: 0, noTimetable: false, withoutClasses: 0, withoutTeacher: 0 };
const bsc = { programmeId: 24, course: "B.Sc" };
const gnm = { programmeId: 44, course: "GNM" };
const slots = [
  { programmeId: 24, yearNo: 1 },
  { programmeId: 24, yearNo: 2 },
  { programmeId: 44, yearNo: 1 },
];
const ready: StepFacts = {
  courses: [
    { programmeId: 24, name: "B.Sc" },
    { programmeId: 44, name: "GNM" },
  ],
  batches: [
    { ...bsc, ...good, batchId: 37, yearNo: 1 },
    { ...bsc, ...good, batchId: 35, yearNo: 2 },
    { ...gnm, ...good, batchId: 38, yearNo: 1 },
  ],
  studying: [],
  newBatches: [24, 44],
  fees: slots,
  staffRules: 60,
  staffWithoutRules: [],
  studentRules: slots,
  holidays: 12,
  previous: { ayId: 1, label: "2026-27", leaveRules: 80 },
  toPromote: [],
  notNeeded: [],
};
/** Just added, with one batch going on to its second year. */
const fresh: StepFacts = {
  ...ready,
  batches: [{ ...bsc, batchId: 35, yearNo: 2, subjects: 9, teachersMissing: 9, noTimetable: true, withoutClasses: 9, withoutTeacher: 0 }],
  newBatches: [],
  fees: [],
  staffRules: 0,
  studentRules: [],
  holidays: 0,
  toPromote: [{ batchId: 35, name: "B.Sc 2026-2030", students: 40 }],
};
const step = (f: StepFacts, id: StepId, year = y2027) => yearSteps(year, f).find((x) => x.id === id)!;

describe("yearSteps", () => {
  it("lists eight steps, all open for a new year", () => {
    const steps = yearSteps(y2027, fresh);
    assert.deepEqual(steps.map((x) => x.id), ["fees", "leave", "holidays", "batch", "promotions", "teachers", "timetable", "current"]);
    assert.equal(stepsDone(steps), 0);
  });
  it("is done by the facts, and at last by being current", () => {
    assert.equal(stepsDone(yearSteps(y2027, ready)), 7);
    assert.equal(stepsDone(yearSteps({ ...y2027, isCurrent: true }, ready)), 8);
  });
  it("has nobody to move up in the first year", () => {
    assert.ok(!yearSteps(y2026, { ...ready, previous: null }).some((x) => x.id === "promotions"));
  });

  it("asks for the fee of every year studied and of new admissions", () => {
    assert.deepEqual(step(fresh, "fees").missing, ["B.Sc, 1st year: not set", "B.Sc, 2nd year: not set", "GNM, 1st year: not set"]);
    assert.deepEqual(step({ ...ready, fees: slots.slice(0, 1) }, "fees").missing, ["B.Sc, 2nd year: not set", "GNM, 1st year: not set"]);
    // Somebody repeats the third year, which no batch is in.
    assert.deepEqual(step({ ...ready, studying: [{ ...bsc, yearNo: 3 }] }, "fees").missing, ["B.Sc, 3rd year: not set"]);
  });
  it("asks for no first-year fee where nobody is admitted", () => {
    assert.deepEqual(step({ ...fresh, notNeeded: ["batch"] }, "fees").missing, ["B.Sc, 2nd year: not set"]);
  });

  it("names the leave rules that are missing", () => {
    assert.deepEqual(step(fresh, "leave").missing, ["No rules for staff", "No rules for students"]);
    const gaps = step({ ...ready, staffWithoutRules: ["Clerk", "Tutor"], studentRules: slots.slice(1) }, "leave");
    assert.deepEqual(gaps.missing, ["No rules for Clerk, Tutor", "No rules for students of B.Sc, 1st year"]);
    assert.equal(gaps.href, "/staff/leave-rules?ayId=2");
    assert.equal(step({ ...ready, studentRules: slots.slice(1) }, "leave").href, "/students/leave-rules?ayId=2");
  });
  it("copies leave rules only where a kind has none", () => {
    assert.ok(canCopyLeave(fresh));
    assert.ok(!canCopyLeave(ready));
    assert.ok(!canCopyLeave({ ...fresh, previous: null }));
    assert.ok(!canCopyLeave({ ...fresh, previous: { ayId: 1, label: "2026-27", leaveRules: 0 } }));
  });

  it("opens the batch that needs work", () => {
    assert.equal(step(fresh, "promotions").href, "/students/promotions?batchId=35&fromAyId=1");
    assert.deepEqual(step(fresh, "promotions").missing, ["B.Sc 2026-2030: 40 students still in 2026-27"]);
    const f = { ...ready, batches: [ready.batches[0], { ...ready.batches[1], teachersMissing: 1, withoutClasses: 1, withoutTeacher: 2 }] };
    assert.deepEqual(step(f, "teachers").missing, ["B.Sc, 2nd year: 1 subject without a teacher"]);
    assert.equal(step(f, "teachers").href, "/academics/offerings?ayId=2&batchId=35");
    assert.deepEqual(step(f, "timetable").missing, ["B.Sc, 2nd year: 1 subject has no classes, 2 classes without a teacher"]);
    assert.equal(step(f, "timetable").href, "/academics/timetable?view=batch&ayId=2&batchId=35");
  });
  it("is not done without a batch or without subjects", () => {
    const none = { ...ready, batches: [] };
    assert.equal(step(none, "teachers").status, "todo");
    assert.equal(step(none, "timetable").status, "todo");
    const empty = { ...ready, batches: [{ ...ready.batches[0], subjects: 0 }] };
    assert.deepEqual(step(empty, "teachers").missing, ["B.Sc, 1st year: no subjects in the Curriculum"]);
    assert.equal(step(empty, "timetable").status, "todo");
  });

  it("puts aside only what the college can do without", () => {
    assert.equal(step({ ...fresh, notNeeded: ["batch"] }, "batch").status, "not_needed");
    assert.equal(step({ ...fresh, notNeeded: ["fees", "promotions"] }, "fees").status, "todo");
    assert.equal(step({ ...fresh, notNeeded: ["fees", "promotions"] }, "promotions").status, "todo");
    // Once the batch is there after all, it is simply done.
    assert.equal(step({ ...ready, notNeeded: ["batch"] }, "batch").status, "done");
    assert.ok(!canSkip("current") && !canSkip("anything"));
  });
});

describe("switchWarnings", () => {
  const warn = (f: StepFacts, today: string) => switchWarnings({ target: y2027, current: y2026, today, steps: yearSteps(y2027, f) });
  it("tells every open step", () => {
    const w = warn(fresh, "2027-06-01");
    assert.equal(w[0], "2027-28 starts only on 04/08/2027.");
    assert.equal(w.length, 8);
    assert.ok(w.includes("Move students up: B.Sc 2026-2030: 40 students still in 2026-27"));
  });
  it("is quiet when all is ready or put aside", () => {
    assert.deepEqual(warn(ready, "2027-08-10"), []);
    assert.deepEqual(warn({ ...ready, holidays: 0, notNeeded: ["holidays"] }, "2027-08-10"), []);
  });
  it("warns when going back to an earlier year", () => {
    const y2025: YearSpan = { ayId: 3, label: "2025-26", startDate: "2025-08-04", endDate: "2026-08-03", isCurrent: false };
    const w = switchWarnings({ target: y2025, current: y2026, today: "2026-12-28", steps: [] });
    assert.match(w[0], /earlier than 2026-27/);
    assert.match(w[1], /ended on 03\/08\/2026/);
  });
});

describe("firstLines", () => {
  it("never hides just one line", () => {
    assert.deepEqual(firstLines(["a", "b", "c"], 2), ["a", "b", "c"]);
    assert.deepEqual(firstLines(["a", "b", "c", "d"], 2), ["a", "b", "and 2 more"]);
  });
});
