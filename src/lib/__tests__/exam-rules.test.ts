import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  buildYearResult,
  categoryPassNote,
  categoryPassPercent,
  checkTeacherReview,
  clinicalHoursCutoff,
  computeExamResult,
  duesHold,
  examDatesText,
  examEmailNote,
  examStarted,
  examStatusChangeError,
  formatSerial,
  hallTicketBlockReasons,
  hallTicketEmailEvent,
  hallTicketState,
  heldTicketNextStep,
  keepsIssuedTicket,
  lockedPaperTicketError,
  markEntryBlockReason,
  needsSupplementary,
  paperOutcome,
  parseMarkEntry,
  passMarksFor,
  passMarksText,
  reevaluationDecision,
  reevaluationWindow,
  releaseResultError,
  resultEmailLines,
  resultGetsMarksheet,
  sitsWithTicket,
  splitBlockReasons,
  type PublishedMark,
  uncheckedTicketsError,
  withholdResultError,
} from "@/lib/exam-rules";

const bands = [
  { gradeId: 1, minPct: 90, maxPct: 100, grade: "O", gradePoint: 10 },
  { gradeId: 2, minPct: 80, maxPct: 89.99, grade: "A+", gradePoint: 9 },
  { gradeId: 3, minPct: 70, maxPct: 79.99, grade: "A", gradePoint: 8 },
  { gradeId: 4, minPct: 60, maxPct: 69.99, grade: "B+", gradePoint: 7 },
  { gradeId: 5, minPct: 50, maxPct: 59.99, grade: "B", gradePoint: 6 },
  { gradeId: 6, minPct: 40, maxPct: 49.99, grade: "C", gradePoint: 5 },
  { gradeId: 7, minPct: 0, maxPct: 39.99, grade: "F", gradePoint: 0 },
];
const divisions = [
  { minPct: 75, label: "Distinction" },
  { minPct: 60, label: "First Division" },
  { minPct: 50, label: "Second Division" },
  { minPct: 40, label: "Pass" },
];

describe("examStatusChangeError", () => {
  it("allows the normal flow and refuses manual publishing", () => {
    assert.match(examStatusChangeError("scheduled", "ongoing") ?? "", /cannot/);
    assert.equal(examStatusChangeError("ongoing", "cancelled"), null);
    assert.equal(examStatusChangeError("cancelled", "draft"), null);
    assert.equal(examStatusChangeError("draft", "cancelled"), null);
    assert.match(examStatusChangeError("draft", "scheduled") ?? "", /Publish schedule/);
    assert.match(examStatusChangeError("ongoing", "published") ?? "", /Publish results/);
    assert.match(examStatusChangeError("scheduled", "scheduled") ?? "", /already/);
    assert.match(examStatusChangeError("published", "cancelled") ?? "", /cannot/);
  });
  it("needs a reason to withdraw published results", () => {
    assert.match(examStatusChangeError("published", "ongoing", "") ?? "", /reason/);
    assert.equal(examStatusChangeError("published", "ongoing", "Wrong paper totals"), null);
  });
});

describe("examStarted", () => {
  it("begins by itself on the day of the first paper", () => {
    assert.equal(examStarted({ status: "scheduled", startDate: "2027-03-10" }, "2027-03-09"), false);
    assert.equal(examStarted({ status: "scheduled", startDate: "2027-03-10" }, "2027-03-10"), true);
    assert.equal(examStarted({ status: "scheduled", startDate: null }, "2027-03-10"), false);
    assert.equal(examStarted({ status: "ongoing", startDate: "2027-03-10" }, "2027-03-01"), true);
    for (const status of ["draft", "published", "cancelled"]) assert.equal(examStarted({ status, startDate: "2027-03-01" }, "2027-03-10"), false);
  });
});

describe("markEntryBlockReason", () => {
  const open = { examStatus: "scheduled", examDate: "2027-03-10", today: "2027-03-10", paperLocked: false, paperActive: true };
  it("opens on the day of the paper", () => {
    assert.equal(markEntryBlockReason(open), null);
    assert.equal(markEntryBlockReason({ ...open, today: "2027-04-01" }), null);
    assert.match(markEntryBlockReason({ ...open, today: "2027-03-09" }) ?? "", /from 10\/03\/2027/);
    assert.equal(markEntryBlockReason({ ...open, examStatus: "ongoing" }), null);
  });
  it("is closed by the exam or once submitted", () => {
    assert.match(markEntryBlockReason({ ...open, examStatus: "published" }) ?? "", /published/);
    assert.match(markEntryBlockReason({ ...open, examStatus: "draft" }) ?? "", /not published yet/);
    assert.match(markEntryBlockReason({ ...open, examStatus: "cancelled" }) ?? "", /cancelled/);
    assert.match(markEntryBlockReason({ ...open, paperLocked: true }) ?? "", /submitted/);
    assert.match(markEntryBlockReason({ ...open, paperActive: false }) ?? "", /taken out/);
  });
});

describe("parseMarkEntry", () => {
  it("parses marks, blanks and absences", () => {
    assert.deepEqual(parseMarkEntry({ raw: "", absent: false }, 75), { kind: "blank" });
    assert.deepEqual(parseMarkEntry({ raw: " 42.5 ", absent: false }, 75), { kind: "marks", marks: 42.5 });
    assert.deepEqual(parseMarkEntry({ raw: "0", absent: false }, 75), { kind: "marks", marks: 0 });
    assert.deepEqual(parseMarkEntry({ raw: "75", absent: false }, 75), { kind: "marks", marks: 75 });
    assert.deepEqual(parseMarkEntry({ raw: "AB", absent: false }, 75), { kind: "absent" });
    assert.deepEqual(parseMarkEntry({ raw: "40", absent: true }, 75), { kind: "absent" });
  });
  it("rejects bad numbers", () => {
    assert.equal(parseMarkEntry({ raw: "75.5", absent: false }, 75).kind, "error");
    assert.equal(parseMarkEntry({ raw: "-1", absent: false }, 75).kind, "error");
    assert.equal(parseMarkEntry({ raw: "12.345", absent: false }, 75).kind, "error");
    assert.equal(parseMarkEntry({ raw: "abc", absent: false }, 75).kind, "error");
  });
});

describe("paperOutcome / computeExamResult", () => {
  const p = (marks: number | null, absent = false, max = 75, pass = 38) => ({ marks, absent, maxMarks: max, passMarks: pass });

  it("classifies a paper", () => {
    assert.equal(paperOutcome(p(38)), "pass");
    assert.equal(paperOutcome(p(37.99)), "fail");
    assert.equal(paperOutcome(p(null, true)), "absent");
    assert.equal(paperOutcome(p(null)), "pending");
    assert.equal(needsSupplementary(p(10)), true);
    assert.equal(needsSupplementary(p(null, true)), true);
    assert.equal(needsSupplementary(p(60)), false);
  });

  it("passes only when every paper passes and grades the rounded percentage", () => {
    const r = computeExamResult([p(20, false, 25, 13), p(60, false, 75, 38)], bands);
    assert.equal(r.total, 80);
    assert.equal(r.max, 100);
    assert.equal(r.pct, 80);
    assert.equal(r.status, "pass");
    assert.equal(r.grade?.grade, "A+");
    assert.equal(r.failedPapers, 0);
  });

  it("does not drop into the gap between bands", () => {
    // 179.99 / 200 = 89.995% → rounds to 90 → O
    const r = computeExamResult([p(179.99, false, 200, 80)], bands);
    assert.equal(r.pct, 90);
    assert.equal(r.grade?.grade, "O");
  });

  it("counts failed and absent papers, and all-absent is absent", () => {
    const r = computeExamResult([p(10, false, 25, 13), p(null, true)], bands);
    assert.equal(r.status, "fail");
    assert.equal(r.failedPapers, 2);
    const a = computeExamResult([p(null, true), p(null, true)], bands);
    assert.equal(a.status, "absent");
    assert.equal(a.grade, null);
  });

  it("gives no grade when a paper is not passed, however high the total", () => {
    const r = computeExamResult([p(10, false, 25, 13), p(75, false, 75, 38)], bands);
    assert.equal(r.pct, 85);
    assert.equal(r.status, "fail");
    assert.equal(r.grade, null);
  });
});

describe("hallTicketBlockReasons", () => {
  const base = {
    blockOnAttendance: true,
    attendanceEligible: true,
    attendanceReasons: [] as string[],
    blockOnDues: true,
    overdue: 0,
    duesTolerance: 0,
  };
  it("is clear when eligible with no overdue fees", () => {
    assert.deepEqual(hallTicketBlockReasons(base), []);
  });
  it("lists attendance and dues blocks, honouring the switches and tolerance", () => {
    const r = hallTicketBlockReasons({ ...base, attendanceEligible: false, attendanceReasons: ["BSN101 theory 60% < 80%"], overdue: 1500 });
    assert.equal(r.length, 2);
    assert.match(r[0], /BSN101/);
    assert.match(r[1], /1500\.00/);
    assert.deepEqual(hallTicketBlockReasons({ ...base, attendanceEligible: false, blockOnAttendance: false }), []);
    assert.deepEqual(hallTicketBlockReasons({ ...base, overdue: 100, duesTolerance: 100 }), []);
  });
  it("adds a clinical hours block per course when switched on", () => {
    const shortages = [
      { label: "BSN101", required: 450, obtained: 300, percent: 66.6 },
      { label: "BSN102", required: 100, obtained: 79.5, percent: 79.5 },
    ];
    const r = hallTicketBlockReasons({ ...base, blockOnClinicalHours: true, clinicalShortages: shortages, clinicalMinPercent: 80 });
    assert.deepEqual(r, ["Clinical hours below 80%: BSN101 300/450 h (66.6%); BSN102 79.5/100 h (79.5%)"]);
    assert.deepEqual(hallTicketBlockReasons({ ...base, blockOnClinicalHours: false, clinicalShortages: shortages }), []);
    assert.deepEqual(hallTicketBlockReasons({ ...base, blockOnClinicalHours: true, clinicalShortages: [] }), []);
  });
});

describe("clinicalHoursCutoff", () => {
  it("uses the exam's first day, or today when that is earlier", () => {
    assert.equal(clinicalHoursCutoff("2027-03-10", "2027-02-20"), "2027-02-20");
    assert.equal(clinicalHoursCutoff("2027-03-10", "2027-03-12"), "2027-03-10");
    assert.equal(clinicalHoursCutoff("2027-03-10 00:00:00", "2027-03-12"), "2027-03-10");
    assert.equal(clinicalHoursCutoff(null, "2027-02-20"), "2027-02-20");
  });
});

describe("reevaluation", () => {
  it("opens on publication and closes after the window", () => {
    assert.deepEqual(reevaluationWindow({ publishedOn: "2026-12-01", windowDays: 15, today: "2026-12-16" }), {
      open: true,
      closesOn: "2026-12-16",
    });
    assert.equal(reevaluationWindow({ publishedOn: "2026-12-01", windowDays: 15, today: "2026-12-17" }).open, false);
    assert.equal(reevaluationWindow({ publishedOn: null, windowDays: 15, today: "2026-12-17" }).open, false);
  });
  it("decides changed or unchanged and validates the new marks", () => {
    assert.deepEqual(reevaluationDecision({ oldMarks: 30, newMarks: 30, maxMarks: 75 }), { status: "unchanged" });
    assert.deepEqual(reevaluationDecision({ oldMarks: 30, newMarks: 41.5, maxMarks: 75 }), { status: "changed" });
    assert.ok("error" in reevaluationDecision({ oldMarks: 30, newMarks: 80, maxMarks: 75 }));
    assert.ok("error" in reevaluationDecision({ oldMarks: 30, newMarks: 30.123, maxMarks: 75 }));
  });
});

describe("formatSerial", () => {
  it("fills the pattern", () => {
    assert.equal(formatSerial("MS-{YEAR}-{SEQ5}", 2026, 7), "MS-2026-00007");
    assert.equal(formatSerial("M/{YY}/{SEQ3}", 2026, 12), "M/26/012");
    assert.equal(formatSerial("", 2026, 1), "MS-2026-00001");
  });
});

describe("buildYearResult", () => {
  const courses = [
    {
      courseId: 1,
      code: "BSN102",
      title: "Anatomy",
      components: [
        { componentId: 11, label: "Internal Assessment", maxMarks: 25, passMarks: 13 },
        { componentId: 12, label: "University Theory", maxMarks: 75, passMarks: 38 },
      ],
    },
    {
      courseId: 2,
      code: "BSN106",
      title: "English",
      components: [{ componentId: 21, label: "College Exam", maxMarks: 75, passMarks: 30 }],
    },
  ];
  const m = (componentId: number, courseId: number, marks: number | null, examId: number, publishedOn: string, extra: Partial<PublishedMark> = {}): PublishedMark => ({
    courseId,
    componentId,
    examId,
    examName: `Exam ${examId}`,
    kind: "final",
    publishedOn,
    marks,
    absent: marks == null,
    maxMarks: componentId === 11 ? 25 : 75,
    passMarks: componentId === 11 ? 13 : componentId === 21 ? 30 : 38,
    ...extra,
  });

  it("is incomplete while a component has no published mark", () => {
    const r = buildYearResult({ courses, marks: [m(11, 1, 20, 1, "2026-11-01")], bands, divisions });
    assert.equal(r.status, "incomplete");
    assert.equal(r.missingComponents, 2);
    assert.equal(r.pct, null);
    assert.equal(r.division, null);
  });

  it("fails a course when any component fails, and a supplementary pass replaces it", () => {
    const marks = [m(11, 1, 20, 1, "2026-11-01"), m(12, 1, 30, 2, "2027-04-01"), m(21, 2, 60, 2, "2027-04-01")];
    const fail = buildYearResult({ courses, marks, bands, divisions });
    assert.equal(fail.status, "fail");
    assert.equal(fail.failedCourses, 1);
    assert.equal(fail.courses[0].status, "fail");
    assert.equal(fail.courses[0].grade, null);
    assert.equal(fail.courses[1].grade, "A+");
    assert.equal(fail.division, null);

    const withSupp = buildYearResult({
      courses,
      marks: [...marks, m(12, 1, 45, 5, "2027-06-10", { kind: "supplementary" })],
      bands,
      divisions,
    });
    assert.equal(withSupp.status, "pass");
    assert.equal(withSupp.courses[0].total, 65);
    assert.equal(withSupp.courses[0].components[1].mark?.examId, 5);
    // (20 + 45 + 60) / 175 = 71.43%
    assert.equal(withSupp.pct, 71.43);
    assert.equal(withSupp.division, "First Division");
    assert.equal(withSupp.courses[1].grade, "A+");
  });

  const total = (marks: number | null, examId: number, on: string, extra: Partial<PublishedMark> = {}) =>
    m(12, 1, marks, examId, on, { internalId: 11, maxMarks: 100, passMarks: 50, ...extra });

  it("takes one total for a paper with its internal marks", () => {
    const r = buildYearResult({ courses, marks: [total(69, 2, "2027-04-01"), m(21, 2, 60, 2, "2027-04-01")], bands, divisions });
    assert.equal(r.status, "pass");
    assert.equal(r.missingComponents, 0);
    assert.deepEqual([r.total, r.max], [129, 175]);
    assert.deepEqual([r.courses[0].total, r.courses[0].max, r.courses[0].pct], [69, 100, 69]);
    // How the total is made up is not known.
    assert.equal(r.courses[0].components[0].mark, null);
    assert.equal(r.courses[0].components[1].mark?.marks, null);
    assert.ok(r.courses[0].components.every((x) => x.inTotal && x.outcome === "pass"));
  });

  it("splits the total when the internal marks are known, and counts them once", () => {
    const r = buildYearResult({ courses, marks: [m(11, 1, 20, 1, "2026-11-01"), total(69, 2, "2027-04-01")], bands, divisions });
    assert.equal(r.courses[0].total, 69);
    assert.equal(r.courses[0].components[0].mark?.marks, 20);
    assert.equal(r.courses[0].components[1].mark?.marks, 49);
    assert.equal(r.courses[0].components[1].mark?.maxMarks, 75);
    // Internal marks that can't belong to the total are not split.
    const odd = buildYearResult({ courses, marks: [m(11, 1, 24, 1, "2026-11-01"), total(20, 2, "2027-04-01")], bands, divisions });
    assert.equal(odd.courses[0].components[1].mark?.marks, null);
  });

  it("passes or fails by the total, and by the later one after a supplementary", () => {
    const first = [m(11, 1, 9, 1, "2026-11-01"), total(45, 2, "2027-04-01")];
    const fail = buildYearResult({ courses, marks: first, bands, divisions });
    assert.equal(fail.courses[0].status, "fail");
    assert.equal(fail.courses[0].pct, 45);
    // The internal marks keep their own word, the total decides.
    const low = buildYearResult({ courses, marks: [m(11, 1, 9, 1, "2026-11-01"), total(69, 2, "2027-04-01")], bands, divisions });
    assert.deepEqual([low.courses[0].components[0].outcome, low.courses[0].status], ["fail", "pass"]);
    const again = buildYearResult({ courses, marks: [...first, total(55, 3, "2027-07-01")], bands, divisions });
    assert.equal(again.courses[0].status, "pass");
    assert.equal(again.courses[0].total, 55);
    const absent = buildYearResult({ courses, marks: [total(null, 2, "2027-04-01")], bands, divisions });
    assert.equal(absent.courses[0].status, "fail");
    assert.equal(absent.courses[0].total, 0);
  });
});

describe("checkTeacherReview", () => {
  const base = { requestStatus: "pending", teachesPaper: true, oldMarks: 30, reviewMarks: 30, maxMarks: 75, remarks: null };
  it("accepts unchanged marks without a note", () => {
    assert.deepEqual(checkTeacherReview(base), { ok: true, changed: false });
  });
  it("needs a note when the marks change", () => {
    assert.ok("error" in checkTeacherReview({ ...base, reviewMarks: 36 }));
    assert.ok("error" in checkTeacherReview({ ...base, reviewMarks: 36, remarks: "  ok  " }));
    assert.deepEqual(checkTeacherReview({ ...base, reviewMarks: 36, remarks: "Q4 was not totalled" }), { ok: true, changed: true });
  });
  it("refuses other teachers, decided requests and invalid marks", () => {
    const err = (r: ReturnType<typeof checkTeacherReview>) => ("error" in r ? r.error : "");
    assert.match(err(checkTeacherReview({ ...base, teachesPaper: false })), /papers you teach/);
    assert.match(err(checkTeacherReview({ ...base, requestStatus: "changed" })), /already decided/);
    assert.match(err(checkTeacherReview({ ...base, reviewMarks: 80, remarks: "too high marks" })), /maximum of 75/);
    assert.match(err(checkTeacherReview({ ...base, reviewMarks: -1 })), /Enter the marks/);
    assert.match(err(checkTeacherReview({ ...base, remarks: "x".repeat(501) })), /under 500/);
  });
  it("a missing original mark counts as a change", () => {
    assert.ok("error" in checkTeacherReview({ ...base, oldMarks: null }));
  });
});

describe("hall-ticket gate", () => {
  it("reads a ticket row as issued, held or none", () => {
    assert.equal(hallTicketState(null), "none");
    assert.equal(hallTicketState({ isEligible: 1 }), "issued");
    assert.equal(hallTicketState({ isEligible: 0 }), "held");
    assert.equal(hallTicketState({ isEligible: true }), "issued");
  });
  it("exams with hall tickets need an issued one; the others do not", () => {
    assert.deepEqual(sitsWithTicket({ hallTickets: true, ticket: "issued" }), { permitted: true });
    assert.equal(sitsWithTicket({ hallTickets: false, ticket: "none" }).permitted, true);
    const held = sitsWithTicket({ hallTickets: true, ticket: "held" });
    assert.ok(!held.permitted && /held back/.test(held.reason));
    const none = sitsWithTicket({ hallTickets: true, ticket: "none" });
    assert.ok(!none.permitted && /No hall ticket/.test(none.reason));
  });
  it("starting, locking or publishing needs every student checked", () => {
    assert.equal(uncheckedTicketsError({ hallTickets: true, unchecked: [], action: "lock" }), null);
    assert.equal(uncheckedTicketsError({ hallTickets: false, unchecked: ["A"], action: "lock" }), null);
    assert.match(uncheckedTicketsError({ hallTickets: true, unchecked: ["A"], action: "lock" }) ?? "", /1 student has .*\(A\).*submitting the marks/);
    const many = uncheckedTicketsError({ hallTickets: true, unchecked: ["A", "B", "C", "D", "E", "F"], action: "publish" }) ?? "";
    assert.match(many, /6 students have .*A, B, C, D, E, ….*publishing/);
  });
  it("a re-check keeps an override, and keeps issued tickets once the exam is ongoing", () => {
    assert.equal(keepsIssuedTicket({ started: false, current: null }), false);
    assert.equal(keepsIssuedTicket({ started: false, current: { isEligible: 1, overrideBy: 5 } }), true);
    assert.equal(keepsIssuedTicket({ started: false, current: { isEligible: 1, overrideBy: null } }), false);
    assert.equal(keepsIssuedTicket({ started: true, current: { isEligible: 1, overrideBy: null } }), true);
    assert.equal(keepsIssuedTicket({ started: true, current: { isEligible: 0, overrideBy: null } }), false);
  });
});

describe("lockedPaperTicketError", () => {
  it("passes when every issued student has marks and no held student does", () => {
    assert.equal(
      lockedPaperTicketError([
        { label: "BSN101 Theory", students: [{ name: "A", ticket: "issued", hasMark: true }, { name: "B", ticket: "held", hasMark: false }] },
      ]),
      null,
    );
  });
  it("names papers where a late-issued student has no marks or a held student has marks", () => {
    const msg =
      lockedPaperTicketError([
        { label: "BSN101 Theory", students: [{ name: "B", ticket: "issued", hasMark: false }] },
        { label: "BSN101 Practical", students: [{ name: "C", ticket: "held", hasMark: true }] },
      ]) ?? "";
    assert.match(msg, /Send/);
    assert.match(msg, /no marks .*BSN101 Theory: B/);
    assert.match(msg, /held back — BSN101 Practical: C/);
  });
});

describe("withheld results", () => {
  const base = { examStatus: "published", resultStatus: "fail", withheld: false, reason: "Fees of ₹12,000 unpaid" };
  it("withholding needs a reason and a result the student sat", () => {
    assert.equal(withholdResultError(base), null);
    assert.match(withholdResultError({ ...base, reason: " ab " }) ?? "", /reason/);
    assert.match(withholdResultError({ ...base, reason: "x".repeat(256) }) ?? "", /255/);
    assert.match(withholdResultError({ ...base, withheld: true }) ?? "", /already/);
    assert.match(withholdResultError({ ...base, resultStatus: "not_permitted" }) ?? "", /did not sit/);
    assert.match(withholdResultError({ ...base, examStatus: "cancelled" }) ?? "", /cancelled/);
    assert.equal(withholdResultError({ ...base, examStatus: "ongoing" }), null);
  });
  it("releasing needs a held result and a note", () => {
    assert.equal(releaseResultError({ examStatus: "published", withheld: true, reason: "Dues cleared" }), null);
    assert.match(releaseResultError({ examStatus: "published", withheld: false, reason: "Dues cleared" }) ?? "", /not on hold/);
    assert.match(releaseResultError({ examStatus: "published", withheld: true, reason: "" }) ?? "", /why/);
  });
  it("marksheets only for results the student sat that are not on hold", () => {
    assert.equal(resultGetsMarksheet("pass", false), true);
    assert.equal(resultGetsMarksheet("fail", false), true);
    assert.equal(resultGetsMarksheet("pass", true), false);
    assert.equal(resultGetsMarksheet("absent", false), false);
    assert.equal(resultGetsMarksheet("not_permitted", false), false);
  });
});

describe("fee holds on hall tickets", () => {
  const reasons = (overdue: number, att = true) =>
    hallTicketBlockReasons({
      blockOnAttendance: true,
      attendanceEligible: att,
      attendanceReasons: ["Theory 60% (needs 80%)"],
      blockOnDues: true,
      overdue,
      duesTolerance: 0,
    }).join(" · ");
  it("finds a dues reason in a stored block reason", () => {
    assert.deepEqual(duesHold(reasons(1000)), { other: [] });
    assert.deepEqual(duesHold(reasons(1000, false)), { other: ["Attendance: Theory 60% (needs 80%)"] });
  });
  it("is null when fees are not a reason", () => {
    assert.equal(duesHold(reasons(0, false)), null);
    assert.equal(duesHold(null), null);
  });
  it("splits stored reasons", () => {
    assert.deepEqual(splitBlockReasons(reasons(250.5, false)), ["Attendance: Theory 60% (needs 80%)", "Overdue fees of ₹250.50"]);
    assert.deepEqual(splitBlockReasons(""), []);
  });
});

describe("student emails", () => {
  const base = { percentage: 72.5, grade: "A", failedPapers: 0, examKind: "final", reevaluationClosesOn: "2027-01-05" };
  it("writes exam dates as people read them", () => {
    assert.equal(examDatesText("2027-03-10", "2027-03-20"), "10/03/2027 to 20/03/2027");
    assert.equal(examDatesText("2027-03-10", "2027-03-10"), "10/03/2027");
    assert.equal(examDatesText("2027-03-10", null), "From 10/03/2027");
    assert.equal(examDatesText(null, null), "Dates to be announced");
  });
  it("gives a pass its score and the re-evaluation deadline", () => {
    const l = resultEmailLines({ ...base, status: "pass" });
    assert.equal(l.outcome, "Pass (72.50%, grade A)");
    assert.equal(l.nextStep, "You can ask for re-totalling or re-evaluation until 05/01/2027.");
  });
  it("tells a failed student about re-evaluation and the supplementary exam", () => {
    const l = resultEmailLines({ ...base, status: "fail", percentage: 38, grade: null, failedPapers: 2 });
    assert.equal(l.outcome, "Fail: 2 papers not cleared (38.00%)");
    assert.match(l.nextStep, /re-evaluation until 05\/01\/2027\. You can register for the supplementary exam for the papers you did not clear/);
  });
  it("leaves out re-evaluation when the window is over and supplementary for internal exams", () => {
    const l = resultEmailLines({ ...base, status: "fail", grade: null, failedPapers: 1, examKind: "internal", reevaluationClosesOn: null });
    assert.equal(l.outcome, "Fail: 1 paper not cleared (72.50%)");
    assert.equal(l.nextStep, "");
    assert.equal(resultEmailLines({ ...base, status: "pass", examKind: "internal" }).nextStep, "");
  });
  it("explains absent and not permitted", () => {
    assert.equal(resultEmailLines({ ...base, status: "absent" }).outcome, "Absent");
    const np = resultEmailLines({ ...base, status: "not_permitted", percentage: null, grade: null });
    assert.equal(np.outcome, "Not permitted to sit (your hall ticket was not issued)");
    assert.equal(np.nextStep, "You can register for the supplementary exam for these papers once it is announced.");
  });
  it("emails only when a hall ticket's state changes", () => {
    assert.equal(hallTicketEmailEvent("none", "issued"), "issued");
    assert.equal(hallTicketEmailEvent("held", "issued"), "issued");
    assert.equal(hallTicketEmailEvent("none", "held"), "held");
    assert.equal(hallTicketEmailEvent("issued", "held"), "held");
    assert.equal(hallTicketEmailEvent("held", "held"), null);
    assert.equal(hallTicketEmailEvent("issued", "issued"), null);
  });
  it("tells a held-back student what to do", () => {
    assert.match(heldTicketNextStep("Overdue fees of ₹1000.00"), /^Pay the overdue fees.*cleared\.$/);
    assert.match(heldTicketNextStep("Attendance: Theory 60% · Overdue fees of ₹10.00"), /other reasons are resolved/);
    assert.equal(heldTicketNextStep("Attendance: Theory 60%"), "Ask the exam office about the reasons above.");
  });
  it("tells the exam cell who was emailed", () => {
    assert.equal(examEmailNote({ skipped: "off", emailed: 0, withoutEmail: [] }), "");
    assert.equal(examEmailNote({ skipped: null, emailed: 0, withoutEmail: [] }), "");
    assert.equal(examEmailNote({ skipped: null, emailed: 1, withoutEmail: ["Asha"] }), " Emailed 1 student. No email address for: Asha.");
    assert.equal(
      examEmailNote({ skipped: null, emailed: 3, withoutEmail: ["A", "B", "C", "D", "E", "F", "G"] }),
      " Emailed 3 students. 7 students have no email address.",
    );
  });
});

it("a category can pass with less than the paper asks for", () => {
  const paper = { maxMarks: 75, passMarks: 38 };
  assert.equal(passMarksFor(paper, null), 38);
  assert.equal(passMarksFor(paper, 40), 30);
  assert.equal(passMarksFor(paper, 36), 27);
  assert.equal(passMarksFor({ maxMarks: 100, passMarks: 50 }, 36), 36);
  // 40% of 25 is 10 and 36% of 50 is 18: no rounding trouble.
  assert.equal(passMarksFor({ maxMarks: 25, passMarks: 13 }, 40), 10);
  assert.equal(passMarksFor({ maxMarks: 50, passMarks: 25 }, 36), 18);
  // Never more than the paper itself asks for.
  assert.equal(passMarksFor({ maxMarks: 100, passMarks: 35 }, 40), 35);
});

it("the pass percentage of a category is read from the list, whatever stands there", () => {
  assert.equal(categoryPassPercent({ pass_percent: 40 }), 40);
  assert.equal(categoryPassPercent('{"pass_percent": 36}'), 36);
  for (const x of [null, undefined, {}, { pass_percent: 0 }, { pass_percent: 140 }, { pass_percent: "" }, "no json"]) assert.equal(categoryPassPercent(x), null);
});

it("pass marks are written out for every category", () => {
  const cats = [
    { label: "OBC", pct: 40 },
    { label: "SC", pct: 36 },
    { label: "ST", pct: 36 },
  ];
  assert.equal(passMarksText({ maxMarks: 75, passMarks: 38 }, cats), "38, OBC 30, SC and ST 27");
  assert.equal(passMarksText({ maxMarks: 75, passMarks: 38 }, []), "38");
  assert.equal(passMarksText({ maxMarks: 75, passMarks: 30 }, cats), "30, SC and ST 27");
  assert.equal(categoryPassNote(cats), "Pass marks: OBC 40%, SC and ST 36%.");
  assert.equal(categoryPassNote([]), null);
});
