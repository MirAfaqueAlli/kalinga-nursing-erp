import assert from "node:assert/strict";
import { test } from "node:test";

import {
  allowedDecisions,
  decisionError,
  enrollmentChangeFor,
  hasLeftCollege,
  nextAcademicYear,
  parsePromotionDecision,
  promotionProblems,
  promotionSummary,
  sectionOverfilled,
  suggestedDecision,
} from "../promotion-rules";

const years = [
  { ayId: 3, label: "2028-29", startDate: "2028-08-01" },
  { ayId: 1, label: "2026-27", startDate: "2026-08-01" },
  { ayId: 2, label: "2027-28", startDate: "2027-08-01" },
  { ayId: 9, label: "undated", startDate: null },
];

test("the next academic year is the soonest later one, never an earlier one", () => {
  assert.equal(nextAcademicYear(years, 1)?.ayId, 2);
  assert.equal(nextAcademicYear(years, 2)?.ayId, 3);
  assert.equal(nextAcademicYear(years, 3), null);
  assert.equal(nextAcademicYear(years, 9), null);
  assert.equal(nextAcademicYear(years, 77), null);
});

test("a missing or unknown decision holds the student", () => {
  assert.equal(parsePromotionDecision(null), "hold");
  assert.equal(parsePromotionDecision("yes"), "hold");
  assert.equal(parsePromotionDecision("detain"), "detain");
});

test("final-year students complete the course and cannot be promoted", () => {
  const base = { durationYears: 4, hasNextYear: true };
  assert.match(decisionError({ ...base, decision: "promote", yearNo: 4 }) ?? "", /final year/);
  assert.equal(decisionError({ ...base, decision: "complete", yearNo: 4 }), null);
  assert.equal(decisionError({ ...base, decision: "detain", yearNo: 4 }), null);
  assert.equal(decisionError({ ...base, decision: "promote", yearNo: 3 }), null);
  assert.match(decisionError({ ...base, decision: "complete", yearNo: 3 }) ?? "", /Only final-year/);
  assert.deepEqual(allowedDecisions(4, 4), ["complete", "detain", "hold"]);
  assert.deepEqual(allowedDecisions(1, 4), ["promote", "detain", "hold"]);
});

test("without a next academic year only completing or holding is possible", () => {
  const base = { durationYears: 3, hasNextYear: false };
  assert.match(decisionError({ ...base, decision: "promote", yearNo: 1 }) ?? "", /next academic year/);
  assert.match(decisionError({ ...base, decision: "detain", yearNo: 3 }) ?? "", /next academic year/);
  assert.equal(decisionError({ ...base, decision: "complete", yearNo: 3 }), null);
  assert.equal(decisionError({ ...base, decision: "hold", yearNo: 1 }), null);
});

test("an unset course duration blocks every decision except hold", () => {
  assert.deepEqual(allowedDecisions(1, 0), ["hold"]);
  assert.match(decisionError({ decision: "promote", yearNo: 1, durationYears: 0, hasNextYear: true }) ?? "", /duration/);
});

test("a student is ready only with a pass, enough attendance and no unpaid fees", () => {
  const ready = { resultStatus: "pass" as const, attendanceShort: false, totalDue: 0 };
  assert.deepEqual(promotionProblems(ready), []);
  assert.deepEqual(promotionProblems({ ...ready, totalDue: 41000 }), ["fees_unpaid"]);
  assert.deepEqual(promotionProblems({ ...ready, attendanceShort: true }), ["attendance_short"]);
  assert.deepEqual(promotionProblems({ resultStatus: "incomplete", attendanceShort: true, totalDue: 1 }), [
    "not_passed",
    "attendance_short",
    "fees_unpaid",
  ]);
});

test("only a student without problems is suggested for moving on", () => {
  const base = { durationYears: 4, hasNextYear: true };
  assert.equal(suggestedDecision({ ...base, problems: [], yearNo: 1 }), "promote");
  assert.equal(suggestedDecision({ ...base, problems: [], yearNo: 4 }), "complete");
  assert.equal(suggestedDecision({ ...base, problems: ["fees_unpaid"], yearNo: 1 }), "hold");
  assert.equal(suggestedDecision({ ...base, problems: ["not_passed"], yearNo: 4 }), "hold");
  assert.equal(suggestedDecision({ ...base, hasNextYear: false, problems: [], yearNo: 1 }), "hold");
});

test("a section cannot be filled beyond capacity but may keep its students", () => {
  assert.ok(sectionOverfilled({ capacity: 30, before: 30, after: 31 }));
  assert.ok(!sectionOverfilled({ capacity: 30, before: 31, after: 31 }));
  assert.ok(!sectionOverfilled({ capacity: 0, before: 0, after: 500 }));
  assert.ok(!sectionOverfilled({ capacity: 30, before: 0, after: 30 }));
});

test("the summary mentions only what happened", () => {
  assert.equal(promotionSummary({ promoted: 2, detained: 1, completed: 0, held: 0, skipped: 0 }), "Promoted 2, detained 1.");
  assert.equal(
    promotionSummary({ promoted: 0, detained: 0, completed: 3, held: 1, skipped: 1 }),
    "Promoted 0, detained 0, completed the course 3. 1 left for later. 1 skipped: already enrolled in the next academic year.",
  );
});

test("leaving closes the current year and coming back reopens it", () => {
  assert.deepEqual(enrollmentChangeFor("active", "dropped"), { close: "dropped" });
  assert.deepEqual(enrollmentChangeFor("active", "passed_out"), { close: "passed_out" });
  assert.equal(enrollmentChangeFor("dropped", "active"), "reopen");
  assert.equal(enrollmentChangeFor("passed_out", "active"), "reopen");
  assert.equal(enrollmentChangeFor("passed_out", "alumni"), null);
  assert.equal(enrollmentChangeFor("active", "detained"), null);
  assert.equal(enrollmentChangeFor("active", "active"), null);
});

test("students who left cannot be moved to another year", () => {
  assert.ok(hasLeftCollege("dropped") && hasLeftCollege("passed_out") && hasLeftCollege("alumni"));
  assert.ok(!hasLeftCollege("active") && !hasLeftCollege("detained"));
});
