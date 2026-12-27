import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { banHold, banReason, isBanReason } from "../exam-rules";
import {
  answerError,
  askError,
  canStep,
  CASE_STATUSES,
  caseView,
  decisionError,
  examInBan,
  mayStep,
  needsExplanation,
  reasonError,
  registerSheet,
  reportError,
  spanText,
  waitsForUs,
  wasHeard,
  type CaseViewer,
  type Decision,
  type Punishment,
  type StaffStep,
} from "../discipline-rules";

const today = "2026-12-26";
const type = (x: Partial<Punishment> = {}): Punishment => ({ valueId: 1, code: "x", label: "Punishment", fine: false, suspension: false, examBan: false, removal: false, ...x });
const decision = (x: Partial<Decision> = {}): Decision => ({ text: "Please keep to the rules.", fine: null, fineBy: "", suspensionFrom: "", suspensionTo: "", banFrom: "", banTo: "", removalOn: "", ...x });
const answered = { status: "answered", answerBy: "2026-12-30" };

describe("steps", () => {
  const steps: Record<StaffStep, string[]> = {
    ask: ["reported", "asked"],
    type_answer: ["reported", "asked"],
    decide: ["reported", "asked", "answered"],
    dismiss: ["reported", "asked", "answered"],
    change: ["reported", "asked", "answered"],
    note: ["reported", "asked", "answered", "decided", "closed", "dismissed", "cancelled"],
    letter_given: ["decided"],
    cancel: ["decided", "closed"],
    take_back: ["reported"],
  };
  it("go only from where they make sense", () => {
    for (const [step, from] of Object.entries(steps)) assert.deepEqual(CASE_STATUSES.filter((s) => canStep(step as StaffStep, s)), from, step);
    assert.equal(canStep("ask", "nonsense"), false);
  });
});

describe("who sees and does what", () => {
  const nobody: CaseViewer = { userId: 1, view: false, decide: false, cancel: false, report: false };
  const x = { reportedBy: 7, studentUserId: 50 };
  it("a reporter sees only their own report", () => {
    const teacher = { ...nobody, userId: 7, report: true };
    assert.equal(caseView(teacher, x), "own");
    assert.equal(caseView({ ...teacher, userId: 8 }, x), "none");
    assert.equal(mayStep(teacher, "take_back", x), true);
    assert.equal(mayStep(teacher, "decide", x), false);
    assert.equal(mayStep({ ...teacher, userId: 8 }, "take_back", x), false);
  });
  it("reading is not deciding, deciding is not cancelling", () => {
    const reader = { ...nobody, view: true };
    assert.equal(caseView(reader, x), "all");
    assert.equal(mayStep(reader, "note", x), false);
    const principal = { ...reader, decide: true };
    assert.equal(mayStep(principal, "decide", x), true);
    assert.equal(mayStep(principal, "cancel", x), false);
    assert.equal(mayStep({ ...principal, cancel: true }, "cancel", x), true);
  });
  it("nobody handles a case about themselves", () => {
    const own = { ...nobody, userId: 50, view: true, decide: true, cancel: true };
    assert.equal(caseView(own, x), "none");
    for (const step of ["ask", "decide", "cancel", "take_back"] as const) assert.equal(mayStep(own, step, { ...x, reportedBy: 50 }), false);
  });
});

describe("hearing the student first", () => {
  it("counts an answer, or a day that is over", () => {
    assert.equal(wasHeard({ status: "reported", answerBy: null }, today), false);
    assert.equal(wasHeard({ status: "asked", answerBy: today }, today), false);
    assert.equal(wasHeard({ status: "asked", answerBy: "2026-12-25" }, today), true);
    assert.equal(wasHeard(answered, today), true);
    assert.equal(waitsForUs({ status: "reported", answerBy: null }, today), true);
    assert.equal(waitsForUs({ status: "asked", answerBy: today }, today), false);
  });
  it("a small warning needs no explanation, everything heavier does", () => {
    const fresh = { status: "reported", answerBy: null };
    assert.equal(decisionError(type(), decision(), fresh, today), null);
    for (const x of [{ fine: true }, { suspension: true }, { examBan: true }, { removal: true }]) {
      assert.equal(needsExplanation(type(x)), true);
      assert.match(decisionError(type(x), decision(), fresh, today) ?? "", /explain first/);
    }
  });
});

describe("decisionError", () => {
  it("checks the fine", () => {
    const t = type({ fine: true });
    const of = (x: Partial<Decision>) => decisionError(t, decision({ fine: 500, fineBy: "2026-12-31", ...x }), answered, today);
    assert.equal(of({}), null);
    assert.equal(of({ fine: 250.5 }), null);
    assert.equal(of({ fine: 19.99 }), null);
    for (const x of [{ fine: null }, { fine: 0 }, { fine: 100_001 }, { fine: 1.005 }, { fineBy: "" }, { fineBy: "2026-12-25" }]) assert.notEqual(of(x), null, JSON.stringify(x));
  });
  it("checks the days", () => {
    const s = type({ suspension: true });
    const days = (suspensionFrom: string, suspensionTo: string) => decisionError(s, decision({ suspensionFrom, suspensionTo }), answered, today);
    assert.equal(days("2026-12-27", "2026-12-31"), null);
    assert.equal(days("2026-12-20", today), null);
    for (const [a, b] of [["", ""], ["2026-12-27", ""], ["2026-12-31", "2026-12-27"], ["2026-12-01", "2026-12-20"], ["2026-12-27", "2036-12-27"]]) assert.notEqual(days(a, b), null, `${a} ${b}`);
    const ban = type({ examBan: true });
    assert.equal(decisionError(ban, decision({ banFrom: today }), answered, today), null);
    assert.notEqual(decisionError(ban, decision(), answered, today), null);
    assert.notEqual(decisionError(ban, decision({ banFrom: today, banTo: "2026-12-25" }), answered, today), null);
    assert.notEqual(decisionError(type({ removal: true }), decision(), answered, today), null);
    assert.equal(decisionError(type({ removal: true }), decision({ removalOn: today }), answered, today), null);
  });
  it("needs words for the student", () => assert.notEqual(decisionError(type(), decision({ text: "No" }), answered, today), null));
});

describe("what was typed", () => {
  const report = { title: "Came without uniform", description: "Third time this month.", happenedOn: today, today, files: 0 };
  it("a report", () => {
    assert.equal(reportError(report), null);
    for (const x of [{ title: "Bad" }, { description: "short" }, { happenedOn: "" }, { happenedOn: "2026-12-27" }, { happenedOn: "0026-12-27" }, { files: 4 }]) assert.notEqual(reportError({ ...report, ...x }), null, JSON.stringify(x));
  });
  it("a request", () => {
    const ask = { text: "Why were you without uniform?", answerBy: "2026-12-30", today };
    assert.equal(askError(ask), null);
    assert.equal(askError({ ...ask, answerBy: today }), null);
    for (const x of [{ answerBy: "" }, { answerBy: "2026-12-25" }, { answerBy: "2027-12-25" }, { text: "Why?" }]) assert.notEqual(askError({ ...ask, ...x }), null, JSON.stringify(x));
  });
  it("a reason and an answer", () => {
    assert.equal(reasonError("It was somebody else."), null);
    assert.notEqual(reasonError("  "), null);
    assert.notEqual(reasonError("x".repeat(1001)), null);
    assert.equal(answerError("I was ill."), null);
    assert.notEqual(answerError(""), null);
  });
});

describe("exam ban", () => {
  const exam = { startDate: "2027-01-10", endDate: "2027-01-20" };
  it("covers an exam that touches its days", () => {
    assert.equal(examInBan(exam, { from: "2027-01-20", to: null }, today), true);
    assert.equal(examInBan(exam, { from: "2027-01-21", to: null }, today), false);
    assert.equal(examInBan(exam, { from: "2026-12-01", to: "2027-01-10" }, today), true);
    assert.equal(examInBan(exam, { from: "2026-12-01", to: "2027-01-09" }, today), false);
    assert.equal(examInBan({ startDate: null, endDate: null }, { from: today, to: null }, today), true);
  });
  it("is known by its words on the hall ticket", () => {
    assert.equal(isBanReason(banReason("DIS-2026-0001")), true);
    assert.equal(isBanReason("Fees overdue"), false);
    assert.equal(banHold(banReason("DIS-2026-0001")), true);
    assert.equal(banHold(null), false);
  });
});

describe("on paper", () => {
  const day = (d: string) => d.split("-").reverse().join("/");
  it("days in words", () => {
    assert.equal(spanText("2026-12-20", null, day), "From 20/12/2026");
    assert.equal(spanText("2026-12-20", "2026-12-20", day), "20/12/2026");
    assert.equal(spanText("2026-12-20", "2026-12-22", day), "20/12/2026 to 22/12/2026");
  });
  it("the register", () => {
    const sheet = registerSheet({
      college: "College",
      only: "Closed",
      date: day,
      rows: [{ caseNo: "DIS-2026-0001", reportedOn: today, happenedOn: null, student: "Asha", admissionNo: "A1", batch: "GNM", kind: "Other", title: "Late", status: "Closed", punishment: "Fine", fine: 500, days: "" }],
    });
    assert.equal(sheet.rows[1][0], "Discipline register: Closed");
    assert.equal(sheet.rows[4].length, sheet.rows[3].length);
    assert.equal(sheet.rows[4][10], 500);
    assert.equal(sheet.widths?.length, sheet.rows[3].length);
  });
});
