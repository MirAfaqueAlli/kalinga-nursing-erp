import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  assessmentShortfalls,
  canResubmitCaseStudy,
  canWithdrawCaseStudy,
  caseStudyReviewError,
  caseStudySubmitError,
  caseStudyTextError,
  evaluationRecordError,
  isOpenCaseStudy,
  scoreError,
  scorePercent,
  workTypeMaxMarks,
  workTypeRequiresFile,
} from "../clinical-assessment-rules";
import { postingCompletionCheck } from "../clinical-training-rules";
import { canReadFile, SUBDIR_LINK_SOURCES } from "../file-access-rules";
import { ALL_PERMISSIONS, ROLE_PERMISSIONS } from "../permissions";

const posting = { status: "active", startDate: "2027-01-04", endDate: "2027-01-16" };

describe("case study status", () => {
  it("treats submitted and returned work as open", () => {
    assert.ok(isOpenCaseStudy("submitted") && isOpenCaseStudy("returned"));
    assert.ok(!isOpenCaseStudy("marked") && !isOpenCaseStudy("withdrawn"));
  });
  it("lets the student withdraw open work and resubmit returned work only", () => {
    assert.ok(canWithdrawCaseStudy("returned"));
    assert.ok(!canWithdrawCaseStudy("marked"));
    assert.ok(canResubmitCaseStudy("returned"));
    assert.ok(!canResubmitCaseStudy("submitted"));
  });
});

describe("work types", () => {
  it("requires a file unless the master says otherwise", () => {
    assert.equal(workTypeRequiresFile(null), true);
    assert.equal(workTypeRequiresFile({ requires_file: false }), false);
  });
  it("uses the master's max marks when valid, else the fallback", () => {
    assert.equal(workTypeMaxMarks({ max_marks: 25 }, 100), 25);
    assert.equal(workTypeMaxMarks({ max_marks: "x" }, 100), 100);
    assert.equal(workTypeMaxMarks({ max_marks: 0 }, 100), 100);
  });
});

describe("scoreError", () => {
  it("accepts a score from 0 to the maximum with two decimals", () => {
    assert.equal(scoreError(0, 50), null);
    assert.equal(scoreError(42.5, 50), null);
    assert.equal(scoreError(50, 50), null);
  });
  it("refuses negative, above maximum, bad maximum and three decimals", () => {
    assert.match(scoreError(-1, 50) ?? "", /0 or more/);
    assert.match(scoreError(51, 50) ?? "", /more than the maximum \(50\)/);
    assert.match(scoreError(5, 0) ?? "", /Maximum marks/);
    assert.match(scoreError(5, 1001, 1000) ?? "", /at most 1000/);
    assert.match(scoreError(4.125, 50) ?? "", /two decimal/);
  });
  it("gives a percentage to one decimal", () => {
    assert.equal(scorePercent(2, 3), 66.7);
    assert.equal(scorePercent(5, 0), 0);
  });
});

describe("caseStudySubmitError", () => {
  it("opens on the first day and closes the window days after the last", () => {
    assert.match(caseStudySubmitError(posting, "2027-01-03", 7) ?? "", /once the posting has started/);
    assert.equal(caseStudySubmitError(posting, "2027-01-04", 7), null);
    assert.equal(caseStudySubmitError(posting, "2027-01-23", 7), null);
    assert.match(caseStudySubmitError(posting, "2027-01-24", 7) ?? "", /closed on 23\/01\/2027/);
  });
  it("refuses signed-off and ended postings", () => {
    assert.match(caseStudySubmitError({ ...posting, status: "completed" }, "2027-01-10", 7) ?? "", /signed off/);
    assert.match(caseStudySubmitError({ ...posting, status: "withdrawn" }, "2027-01-10", 7) ?? "", /no longer active/);
  });
  it("checks the title and note length", () => {
    assert.match(caseStudyTextError("ab", null) ?? "", /at least 3/);
    assert.equal(caseStudyTextError("Care plan", null), null);
    assert.match(caseStudyTextError("Care plan", "x".repeat(1001)) ?? "", /1000/);
  });
});

describe("caseStudyReviewError", () => {
  const base = { action: "mark" as const, status: "submitted", postingStatus: "active", feedback: null };
  it("marks submitted work and revises marked work", () => {
    assert.equal(caseStudyReviewError(base), null);
    assert.equal(caseStudyReviewError({ ...base, status: "marked" }), null);
  });
  it("refuses returned and withdrawn work", () => {
    assert.match(caseStudyReviewError({ ...base, status: "returned" }) ?? "", /back with the student/);
    assert.match(caseStudyReviewError({ ...base, status: "withdrawn" }) ?? "", /withdrawn/);
  });
  it("returns only submitted work, with feedback", () => {
    assert.match(caseStudyReviewError({ ...base, action: "return" }) ?? "", /what to rework/);
    assert.equal(caseStudyReviewError({ ...base, action: "return", feedback: "Add the drug study" }), null);
    assert.match(
      caseStudyReviewError({ ...base, action: "return", status: "marked", feedback: "Add more" }) ?? "",
      /Only work awaiting marks/,
    );
  });
  it("locks work once the posting is signed off", () => {
    assert.match(caseStudyReviewError({ ...base, postingStatus: "completed" }) ?? "", /locked/);
  });
});

describe("evaluationRecordError", () => {
  it("allows a date from the posting's start up to today, also after it ends", () => {
    assert.equal(evaluationRecordError(posting, "2027-01-16", "2027-01-20"), null);
    assert.equal(evaluationRecordError(posting, "2027-01-20", "2027-01-20"), null);
  });
  it("refuses future dates, dates before the start, and locked postings", () => {
    assert.match(evaluationRecordError(posting, "2027-01-21", "2027-01-20") ?? "", /future/);
    assert.match(evaluationRecordError(posting, "2027-01-03", "2027-01-20") ?? "", /before the posting started/);
    assert.match(evaluationRecordError({ ...posting, status: "completed" }, "2027-01-16", "2027-01-20") ?? "", /locked/);
    assert.match(evaluationRecordError(posting, "bad", "2027-01-20") ?? "", /valid/);
  });
});

describe("assessment sign-off shortfalls", () => {
  const base = { requireEvaluation: true, hasEvaluation: false, requireMarkedWork: true, awaitingMarks: 2, returned: 1 };
  it("lists a missing evaluation and open work", () => {
    assert.deepEqual(assessmentShortfalls(base), [
      "Clinical evaluation not recorded",
      "2 case studies awaiting marks",
      "1 case study returned for rework",
    ]);
  });
  it("honours the settings switches", () => {
    assert.deepEqual(assessmentShortfalls({ ...base, requireEvaluation: false, requireMarkedWork: false }), []);
  });
  it("feeds the posting completion check", () => {
    const c = postingCompletionCheck({
      status: "active",
      endDate: "2027-01-16",
      hoursRequired: 72,
      hoursCompleted: 72,
      todayIso: "2027-01-16",
      procedures: null,
      extraShortfalls: assessmentShortfalls({ ...base, awaitingMarks: 0, returned: 0 }),
    });
    assert.equal(c.ready, false);
    assert.deepEqual(c.shortfalls, ["Clinical evaluation not recorded"]);
  });
});

describe("clinical work files", () => {
  const link = { kind: "clinical_case_study" as const, ownerUserId: 57 };
  const reader = (userId: number, permissions: string[]) => ({ userId, isSuper: false, permissions });
  it("is read through the record only", () => {
    assert.deepEqual(SUBDIR_LINK_SOURCES["clinical-work"], ["clinical_case_study"]);
    assert.ok(!canReadFile(reader(99, ["student.self.view"]), "clinical-work", []));
  });
  it("lets the student, the supervisor and log-book readers open it, nobody else", () => {
    assert.ok(canReadFile(reader(57, []), "clinical-work", [link]));
    assert.ok(canReadFile(reader(10, ["clinical.assessment.record"]), "clinical-work", [{ ...link, grantsReader: true }]));
    assert.ok(canReadFile(reader(20, ["clinical.logbook.view"]), "clinical-work", [link]));
    assert.ok(!canReadFile(reader(10, ["clinical.assessment.record"]), "clinical-work", [link]));
    assert.ok(!canReadFile(reader(58, ["student.self.view"]), "clinical-work", [link]));
  });
});

describe("clinical assessment grants", () => {
  const perms = (role: string) => new Set<string>(ROLE_PERMISSIONS[role] ?? []);
  it("registers both permissions", () => {
    for (const code of ["clinical.assessment.record", "clinical.assessment.manage"]) {
      assert.ok((ALL_PERMISSIONS as readonly string[]).includes(code), code);
    }
  });
  it("lets instructors and faculty assess their own rotations, an HOD their departments', the Principal any", () => {
    for (const role of ["Clinical Instructor", "Faculty"]) {
      assert.ok(perms(role).has("clinical.assessment.record"), role);
      assert.ok(!perms(role).has("clinical.assessment.manage"), role);
    }
    for (const role of ["Principal", "Vice-Principal"]) assert.ok(perms(role).has("clinical.assessment.manage"), role);
    assert.ok(perms("HOD").has("clinical.assessment.department"));
    assert.ok(!perms("HOD").has("clinical.assessment.manage"));
    assert.ok(![...perms("Student")].some((c) => c.startsWith("clinical.assessment")));
  });
});
