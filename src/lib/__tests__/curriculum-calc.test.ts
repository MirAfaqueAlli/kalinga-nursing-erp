import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  buildProgrammeCurriculumSummary,
  computeCurriculumYearSummary,
  enrichCurriculumCourseRow,
  resolveDivisionRule,
  resolveGradeBand,
  sortDivisionRules,
  validateDivisionRules,
  validateGradeScale,
  type HourComponentDTO,
} from "../curriculum-calc";

describe("curriculum hour & assessment calculations", () => {
  const baseComponents: HourComponentDTO[] = [
    { valueId: 1, code: "theory", label: "Theory", sortOrder: 10 },
    { valueId: 2, code: "practical", label: "Practical / Lab", sortOrder: 20 },
    { valueId: 3, code: "clinical", label: "Clinical", sortOrder: 30 },
    { valueId: 4, code: "internship", label: "Internship", sortOrder: 40 },
  ];

  it("computes year totals across all hour components and assessment names + dynamic 5th component", () => {
    const withCustomComp: HourComponentDTO[] = [
      ...baseComponents,
      { valueId: 5, code: "simulation", label: "Simulation", sortOrder: 50 },
    ];

    const anat = enrichCurriculumCourseRow(
      {
        ccId: 101,
        programmeId: 1,
        courseId: 1,
        courseCode: "BSCN-101",
        courseTitle: "Anatomy & Physiology",
        courseTypeId: 10,
        courseTypeLabel: "Combined",
        credits: 6,
        yearNo: 1,
        semesterNo: 1,
        isElective: false,
        sortOrder: 10,
        isActive: true,
        hoursByComponentId: { 1: 90, 2: 30, 5: 12 },
        assessmentComponents: [
          {
            componentId: 1,
            ccId: 101,
            examTypeId: 1,
            name: "Internal",
            maxMarks: 25,
            passMarks: 12,
            sortOrder: 10,
            isActive: true,
          },
          {
            componentId: 2,
            ccId: 101,
            examTypeId: 2,
            name: "Council",
            maxMarks: 75,
            passMarks: 38,
            sortOrder: 20,
            isActive: true,
          },
        ],
      },
      withCustomComp,
    );

    const fon = enrichCurriculumCourseRow(
      {
        ccId: 102,
        programmeId: 1,
        courseId: 2,
        courseCode: "BSCN-102",
        courseTitle: "Foundations of Nursing",
        courseTypeId: 10,
        courseTypeLabel: "Combined",
        credits: 8,
        yearNo: 1,
        semesterNo: 1,
        isElective: false,
        sortOrder: 20,
        isActive: true,
        hoursByComponentId: { 1: 120, 2: 80, 3: 240, 5: 18 },
        assessmentComponents: [
          {
            componentId: 3,
            ccId: 102,
            examTypeId: 1,
            name: "Internal",
            maxMarks: 50,
            passMarks: 25,
            sortOrder: 10,
            isActive: true,
          },
          {
            componentId: 4,
            ccId: 102,
            examTypeId: 2,
            name: "Council",
            maxMarks: 100,
            passMarks: 50,
            sortOrder: 20,
            isActive: true,
          },
          {
            componentId: 5,
            ccId: 102,
            examTypeId: 3,
            name: "Practical Viva",
            maxMarks: 50,
            passMarks: 25,
            sortOrder: 30,
            isActive: true,
          },
        ],
      },
      withCustomComp,
    );

    const inactive = enrichCurriculumCourseRow(
      {
        ccId: 103,
        programmeId: 1,
        courseId: 3,
        courseCode: "OLD-100",
        courseTitle: "Archived Course",
        courseTypeId: null,
        courseTypeLabel: null,
        credits: 3,
        yearNo: 1,
        semesterNo: 1,
        isElective: false,
        sortOrder: 30,
        isActive: false,
        hoursByComponentId: { 1: 500 },
        assessmentComponents: [
          {
            componentId: 6,
            ccId: 103,
            examTypeId: 1,
            name: "Internal",
            maxMarks: 100,
            passMarks: 50,
            sortOrder: 10,
            isActive: true,
          },
        ],
      },
      withCustomComp,
    );

    const year1 = computeCurriculumYearSummary(1, [anat, fon, inactive], withCustomComp);
    assert.equal(year1.totalCredits, 14);
    assert.equal(year1.hourTotals.find((h) => h.code === "theory")?.totalHours, 210);
    assert.equal(year1.hourTotals.find((h) => h.code === "practical")?.totalHours, 110);
    assert.equal(year1.hourTotals.find((h) => h.code === "clinical")?.totalHours, 240);
    assert.equal(year1.hourTotals.find((h) => h.code === "simulation")?.totalHours, 30);
    assert.equal(year1.totalHours, 590);
    assert.deepEqual(year1.assessmentTotals, [
      { name: "Internal", totalMaxMarks: 75, totalPassMarks: 37 },
      { name: "Council", totalMaxMarks: 175, totalPassMarks: 88 },
      { name: "Practical Viva", totalMaxMarks: 50, totalPassMarks: 25 },
    ]);
    assert.equal(year1.totalMaxMarks, 300);
    assert.equal(year1.totalPassMarks, 150);

    const year2Course = enrichCurriculumCourseRow(
      {
        ccId: 201,
        programmeId: 1,
        courseId: 4,
        courseCode: "BSCN-201",
        courseTitle: "Medical-Surgical Nursing I",
        courseTypeId: 10,
        courseTypeLabel: "Combined",
        credits: 10,
        yearNo: 2,
        semesterNo: 3,
        isElective: false,
        sortOrder: 10,
        isActive: true,
        hoursByComponentId: { 1: 150, 3: 400, 4: 100 },
        assessmentComponents: [
          {
            componentId: 7,
            ccId: 201,
            examTypeId: 1,
            name: "Internal",
            maxMarks: 25,
            passMarks: 12,
            sortOrder: 10,
            isActive: true,
          },
          {
            componentId: 8,
            ccId: 201,
            examTypeId: 2,
            name: "Council",
            maxMarks: 75,
            passMarks: 38,
            sortOrder: 20,
            isActive: true,
          },
        ],
      },
      withCustomComp,
    );

    const summary = buildProgrammeCurriculumSummary(
      [anat, fon, inactive, year2Course],
      withCustomComp,
      [1, 2],
    );
    assert.equal(summary.grandTotals.totalSubjects, 3);
    assert.equal(summary.grandTotals.totalCredits, 24);
    assert.equal(
      summary.grandTotals.hourTotals.find((h) => h.code === "theory")?.totalHours,
      360,
    );
    assert.equal(
      summary.grandTotals.hourTotals.find((h) => h.code === "clinical")?.totalHours,
      640,
    );
    assert.equal(
      summary.grandTotals.hourTotals.find((h) => h.code === "internship")?.totalHours,
      100,
    );
    assert.equal(summary.grandTotals.totalHours, 1240);
    assert.equal(summary.grandTotals.totalMaxMarks, 400);
  });
});

describe("grade scale & division rule validation", () => {
  it("accepts contiguous decimal grade scale without errors or warnings", () => {
    const res = validateGradeScale([
      { minPct: 90, maxPct: 100, grade: "O", gradePoint: 10 },
      { minPct: 75, maxPct: 89.99, grade: "A", gradePoint: 8.5 },
      { minPct: 60, maxPct: 74.99, grade: "B", gradePoint: 7 },
      { minPct: 0, maxPct: 59.99, grade: "C", gradePoint: 5 },
    ]);
    assert.equal(res.valid, true);
    assert.equal(res.errors.length, 0);
    assert.equal(res.warnings.length, 0);
  });

  it("blocks overlapping grade ranges", () => {
    const res = validateGradeScale([
      { minPct: 60, maxPct: 80, grade: "A", gradePoint: 8 },
      { minPct: 75, maxPct: 100, grade: "A+", gradePoint: 9 },
    ]);
    assert.equal(res.valid, false);
    assert.ok(res.errors[0]?.includes("overlap"));
  });

  it("warns on uncovered gaps without blocking save", () => {
    const res = validateGradeScale([
      { minPct: 75, maxPct: 100, grade: "A", gradePoint: 8 },
      { minPct: 0, maxPct: 59.99, grade: "C", gradePoint: 5 },
    ]);
    assert.equal(res.valid, true);
    assert.ok(res.warnings.some((w) => w.includes("Gap between")));
  });

  it("sorts and resolves division rules descending by minimum percentage", () => {
    const rules = [
      { minPct: 50, label: "Second Division" },
      { minPct: 75, label: "Distinction" },
      { minPct: 60, label: "First Division" },
      { minPct: 40, label: "Pass" },
    ];
    const check = validateDivisionRules(rules);
    assert.equal(check.valid, true);
    const sorted = sortDivisionRules(rules);
    assert.equal(sorted[0].label, "Distinction");
    assert.equal(resolveDivisionRule(82, rules)?.label, "Distinction");
    assert.equal(resolveDivisionRule(65, rules)?.label, "First Division");
    assert.equal(resolveDivisionRule(32, rules), null);

    const bands = [
      { minPct: 75, maxPct: 100, grade: "A", gradePoint: 8 },
      { minPct: 0, maxPct: 74.99, grade: "B", gradePoint: 6 },
    ];
    assert.equal(resolveGradeBand(75, bands)?.grade, "A");
  });
});
