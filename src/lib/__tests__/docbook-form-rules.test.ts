import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  attemptsOf,
  boardExamsOf,
  gotHours,
  homeAddress,
  hourBlock,
  isSchoolSubject,
  lastYearBlocks,
  leaveRow,
  markTable,
  repeatText,
  wholeCourse,
  yearSummary,
} from "../docbook-form-rules";
import { buildYearResult, type PublishedMark, type YearCourse } from "../exam-rules";
import { studentHours, type HourPart, type HourTally } from "../hours-sheet-rules";

const comp = (componentId: number, label: string, maxMarks: number) => ({ componentId, label, maxMarks, passMarks: maxMarks / 2 });
const theory = (id: number) => [comp(id, "Internal Assessment", 25), comp(id + 1, "University / Council Theory", 75)];
const practical = (id: number) => [comp(id + 2, "Internal Assessment (Practical)", 50), comp(id + 3, "University / Council Practical", 50)];
const school = (id: number) => [comp(id, "Internal Assessment", 50), comp(id + 1, "College / School Examination", 50)];
const course = (courseId: number, components: YearCourse["components"]): YearCourse => ({ courseId, code: `C${courseId}`, title: `Subject ${courseId}`, components });
const mark = (courseId: number, componentId: number, marks: number | null, maxMarks: number, more: Partial<PublishedMark> = {}): PublishedMark => ({
  courseId,
  componentId,
  examId: 1,
  examName: "Board",
  kind: "final",
  publishedOn: "2027-06-30",
  marks,
  absent: false,
  maxMarks,
  passMarks: maxMarks / 2,
  ...more,
});
const result = (courses: YearCourse[], marks: PublishedMark[]) => buildYearResult({ courses, marks, bands: [], divisions: [] });

const YEAR1 = [course(1, theory(10)), course(2, theory(20)), course(3, [...theory(30), ...practical(30)]), course(4, theory(40)), course(5, [])];

describe("marks on the docbook", () => {
  it("prints papers, then practicals, with the totals of the form before there are marks", () => {
    const t = markTable(result(YEAR1, []).courses);
    assert.deepEqual(t.rows.map((r) => r.label), ["Paper - I", "Paper - II", "Paper - III", "Paper - IV", "Practical - I"]);
    assert.deepEqual([t.internalMax, t.examMax, t.max, t.got], [150, 350, 500, ""]);
    assert.ok(t.rows.every((r) => r.got === "" && r.internalGot === "" && r.examGot === ""));
  });

  it("prints a board's total alone, and its parts when the internal marks are known", () => {
    const total = mark(1, 11, 69, 100, { internalId: 10 });
    const alone = markTable(result([YEAR1[0]], [total]).courses).rows[0];
    assert.deepEqual([alone.internalGot, alone.examGot, alone.got], ["", "", "69"]);
    const both = markTable(result([YEAR1[0]], [total, mark(1, 10, 20, 25, { examId: 2 })]).courses).rows[0];
    assert.deepEqual([both.internalGot, both.examGot, both.got], ["20", "49", "69"]);
  });

  it("adds separate marks, says Absent, and keeps the total open while something is missing", () => {
    const t = markTable(result([YEAR1[0], YEAR1[1]], [mark(1, 10, 20, 25), mark(1, 11, 50.5, 75), mark(2, 20, 15, 25), mark(2, 21, null, 75, { absent: true })]).courses);
    assert.deepEqual(t.rows.map((r) => r.got), ["70.5", "15"]);
    assert.equal(t.rows[1].examGot, "Absent");
    assert.equal(t.got, "85.5");
    assert.equal(markTable(result([YEAR1[0], YEAR1[1]], [mark(1, 10, 20, 25), mark(1, 11, 50, 75)]).courses).got, "");
  });

  it("a paper given as one total and missed is Absent with 0 in the sum", () => {
    const t = markTable(result([YEAR1[0], YEAR1[1]], [mark(1, 11, null, 100, { internalId: 10, absent: true }), mark(2, 21, 60, 100, { internalId: 20 })]).courses);
    assert.deepEqual([t.rows[0].got, t.rows[1].got, t.got], ["Absent", "60", "60"]);
  });

  it("knows the school's own examination", () => {
    assert.equal(isSchoolSubject({ components: school(1) }), true);
    assert.equal(isSchoolSubject({ components: theory(1) }), false);
    assert.equal(isSchoolSubject({ components: [] }), false);
  });

  it("counts how often a paper was sat, not how many examinations there were", () => {
    const c = result([course(3, [...theory(30), ...practical(30)])], []).courses;
    const first = [mark(3, 31, 30, 75), mark(3, 33, 40, 50, { examId: 2 })];
    assert.deepEqual(attemptsOf(c, first), { attempted: true, repeats: 0 });
    assert.deepEqual(attemptsOf(c, [...first, mark(3, 31, 50, 75, { examId: 5 })]), { attempted: true, repeats: 1 });
    assert.deepEqual(attemptsOf(c, [mark(3, 31, null, 75, { absent: true }), mark(3, 31, 50, 75, { examId: 5 })]), { attempted: true, repeats: 0 });
    assert.deepEqual(attemptsOf(c, [mark(3, 30, 20, 25)]), { attempted: false, repeats: 0 });
    assert.deepEqual([0, 1, 2, 3].map((repeats) => repeatText({ attempted: true, repeats })), ["", "Once", "Twice", "3 times"]);
  });

  it("takes the roll number and date from council examinations only, the newest first", () => {
    const c = result([YEAR1[0], YEAR1[1]], [mark(1, 10, 20, 25, { examId: 9, publishedOn: "2027-09-01" }), mark(1, 11, 50, 75), mark(2, 21, 50, 75, { examId: 4, publishedOn: "2027-12-01" })]).courses;
    assert.deepEqual(boardExamsOf(c), [4, 1]);
  });

  it("gives the year and the whole course", () => {
    const full = result([YEAR1[0]], [mark(1, 11, 70, 100, { internalId: 10 })]);
    const failed = result([YEAR1[1]], [mark(2, 21, 30, 100, { internalId: 20 })]);
    const [a, b] = [full, failed].map((r) => ({ tables: [markTable(r.courses)], status: r.status }));
    assert.deepEqual(yearSummary(a.tables), { total: "100", got: "70", pct: "70%" });
    assert.deepEqual(wholeCourse([a, a]), { total: "200", got: "140", pct: "70%" });
    assert.deepEqual(wholeCourse([a, b]), { total: "200", got: "", pct: "" });
    assert.deepEqual(yearSummary([markTable([])]), { total: "", got: "", pct: "" });
  });
});

const PARTS: HourPart[] = ["theory", "practical", "clinical", "internship"].map((code, i) => ({ valueId: i + 1, code, label: code, sortOrder: i }));
const hours = (subjects: Array<{ ccId: number; title?: string; needed: Record<number, number> }>, tallies: Array<Partial<HourTally> & { ccId: number; componentId: number }> = []) =>
  studentHours({
    subjects: subjects.map((s) => ({ yearNo: 1, title: `S${s.ccId}`, ...s })),
    parts: PARTS,
    studied: [{ enrollmentId: 1, yearNo: 1 }],
    tallies: tallies.map((t) => ({ enrollmentId: 1, held: 0, attended: 0, before: 0, reason: null, ...t })),
  });

describe("hours on the docbook", () => {
  const year1: Array<{ ccId: number; needed: Record<number, number> }> = [
    { ccId: 1, needed: { 1: 210, 2: 200, 3: 680 } },
    { ccId: 2, needed: { 1: 180, 3: 320 } },
    { ccId: 3, needed: { 1: 15, 2: 15 } },
  ];

  it("writes hours and weeks as the form does", () => {
    const b = hourBlock(null, hours(year1), { theory: 16, practical: { 1: 22, 2: 8 } });
    assert.deepEqual(b.rows.map((r) => r.practical), ["200 (Lab) + 680 hrs. (22 weeks)", "320 hrs. (8 weeks)", "15 hrs."]);
    assert.equal(b.total.theory, "405 hrs. (16 weeks)");
    assert.equal(b.total.practical, "1,215 hrs. (30 weeks)");
    assert.equal(b.all, "1,620 hrs.");
  });

  it("leaves the weeks together out while one is not known", () => {
    assert.equal(hourBlock(null, hours(year1), { theory: null, practical: { 1: 22 } }).total.practical, "1,215 hrs.");
  });

  it("writes attended and held, and hours from before the ERP alone", () => {
    const [x] = hours([year1[0]], [{ ccId: 1, componentId: 1, held: 214, attended: 208 }, { ccId: 1, componentId: 3, before: 600 }, { ccId: 1, componentId: 3, held: 10, attended: 8 }]);
    const row = hourBlock(null, [x], { theory: null, practical: {} }).rows[0];
    assert.equal(row.theoryGot, "208 / 214");
    assert.equal(row.practicalGot, "608");
    assert.equal(gotHours([]), "");
  });

  it("puts the last year in Paper-I, Paper-II and the clinical area", () => {
    const subjects = hours([
      { ccId: 1, needed: { 1: 140, 3: 560 } },
      { ccId: 2, needed: { 1: 12 } },
      { ccId: 3, needed: { 1: 50 } },
      { ccId: 4, needed: { 4: 1152 } },
    ]);
    const [one, two, area] = lastYearBlocks(subjects, new Set([3]), "3RD YEAR", { theory: 9, practical: { 4: 24 } });
    assert.deepEqual([one.title, one.rows.length, one.total.theory], ["3RD YEAR PAPER - I", 2, "152 hrs."]);
    assert.deepEqual([two.title, two.rows.length, two.all], ["3RD YEAR PAPER - II", 1, ""]);
    assert.equal(area.rows.length, 5);
    assert.ok(area.rows.every((r) => r.practical === ""));
    assert.equal(area.total.practical, "1,152 hrs. (24 weeks)");
  });

  it("shows the areas of the internship once they are subjects of their own", () => {
    const area = lastYearBlocks(hours([{ ccId: 4, title: "Internship: Child Health Nursing", needed: { 4: 258 } }, { ccId: 5, needed: { 4: 86 } }]), new Set(), "3RD YEAR", { theory: null, practical: { 4: 6, 5: 2 } });
    assert.deepEqual(area.map((b) => b.title), ["3RD YEAR CLINICAL AREA"]);
    assert.deepEqual(area[0].rows.map((r) => r.practical), ["258 hrs. (6 weeks)", "86 hrs. (2 weeks)"]);
    assert.deepEqual(area[0].rows.map((r) => r.title), ["Child Health Nursing", "S5"]);
    assert.equal(area[0].total.practical, "344 hrs. (8 weeks)");
  });
});

describe("leave and address on the docbook", () => {
  const types = (annual: number, sick: number, other = 0) => [
    { leaveTypeName: "Annual Leave", allowedDays: 30, availedDays: annual },
    { leaveTypeName: "Sick Leave", allowedDays: 10, availedDays: sick },
    { leaveTypeName: "Others", allowedDays: 5, availedDays: other },
  ];
  const row = (p: Partial<Parameters<typeof leaveRow>[0]>) => leaveRow({ label: "1st year", types: types(0, 0), over: true, studyLeave: [], remark: "", ...p });

  it("says No sick leave only when the year is over and none was taken", () => {
    assert.equal(row({}).noSickLeave, true);
    assert.equal(row({ over: false }).noSickLeave, false);
    const some = row({ types: types(30, 1) });
    assert.deepEqual([some.annualTotal, some.annualTaken, some.sickTotal, some.sickTaken, some.noSickLeave], ["30 days", "30 days", "10 days", "1 day", false]);
    assert.deepEqual([row({}).annualTaken, row({ over: false }).annualTaken], ["0 days", ""]);
  });

  it("names other leave under the remarks", () => {
    assert.equal(row({ types: types(0, 0, 2), remark: "Fever in March" }).remarks, "Fever in March; Others: 2 days");
  });

  it("takes the home address", () => {
    const a = (addressType: string, postOffice: string | null, isActive = true) => ({ addressType, addressTypeLabel: null, postOffice, district: "Khordha", isActive });
    assert.equal(homeAddress([a("current", "A"), a("permanent", "B")]).postOffice, "B");
    assert.equal(homeAddress([a("current", "A"), a("permanent", "B", false)]).postOffice, "A");
    assert.deepEqual(homeAddress([a("local_guardian", "C")]), { postOffice: "", district: "" });
  });
});
