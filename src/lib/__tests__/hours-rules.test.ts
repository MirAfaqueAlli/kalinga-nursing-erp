import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  aggregateRawAttendanceHours,
  buildHoursReportModel,
  resolveHourComponentForSession,
  type HourComponentRef,
} from "../hours-rules";

const SAMPLE_COMPONENTS: HourComponentRef[] = [
  { valueId: 1, code: "theory", label: "Theory", sortOrder: 10 },
  { valueId: 2, code: "practical", label: "Practical / Lab", sortOrder: 20 },
  { valueId: 3, code: "clinical", label: "Clinical", sortOrder: 30 },
  { valueId: 4, code: "internship", label: "Internship", sortOrder: 40 },
];

describe("session type to hour_component resolution", () => {
  it("resolves exact codes, metadata overrides, and category fallbacks accurately", () => {
    assert.equal(
      resolveHourComponentForSession({
        sessionTypeCode: "theory",
        hourComponents: SAMPLE_COMPONENTS,
      })?.code,
      "theory",
    );
    assert.equal(
      resolveHourComponentForSession({
        sessionTypeCode: "practical",
        hourComponents: SAMPLE_COMPONENTS,
      })?.code,
      "practical",
    );
    assert.equal(
      resolveHourComponentForSession({
        sessionTypeCode: "clinical",
        hourComponents: SAMPLE_COMPONENTS,
      })?.code,
      "clinical",
    );
    // Custom session type with category fallback -> practical
    assert.equal(
      resolveHourComponentForSession({
        sessionTypeCode: "ward_round",
        sessionTypeExtra: { category: "practical" },
        hourComponents: SAMPLE_COMPONENTS,
      })?.code,
      "practical",
    );
    // Explicit metadata hour_component_code override -> internship
    assert.equal(
      resolveHourComponentForSession({
        sessionTypeCode: "clinical",
        sessionTypeExtra: { hour_component_code: "internship" },
        hourComponents: SAMPLE_COMPONENTS,
      })?.code,
      "internship",
    );
  });
});

describe("idempotent raw attendance hours aggregation", () => {
  it("deduplicates repeated session rows and toggles approved leave via setting", () => {
    const raw = [
      {
        enrollmentId: 100,
        ccId: 5,
        sessionId: 501,
        durationHours: 1.5,
        sessionTypeCode: "theory",
        sessionTypeExtra: { category: "theory" },
        statusCode: "present",
        statusExtra: { counts_as_present: true },
      },
      // Duplicate emission of the exact same sessionId (should not double count!)
      {
        enrollmentId: 100,
        ccId: 5,
        sessionId: 501,
        durationHours: 1.5,
        sessionTypeCode: "theory",
        sessionTypeExtra: { category: "theory" },
        statusCode: "present",
        statusExtra: { counts_as_present: true },
      },
      {
        enrollmentId: 100,
        ccId: 5,
        sessionId: 502,
        durationHours: 2.25,
        sessionTypeCode: "practical",
        sessionTypeExtra: { category: "practical" },
        statusCode: "on_duty",
        statusExtra: { counts_as_present: true, is_on_duty: true },
      },
      {
        enrollmentId: 100,
        ccId: 5,
        sessionId: 503,
        durationHours: 1,
        sessionTypeCode: "theory",
        sessionTypeExtra: { category: "theory" },
        statusCode: "leave",
        statusExtra: { counts_as_present: false, is_leave: true },
      },
      {
        enrollmentId: 100,
        ccId: 5,
        sessionId: 504,
        durationHours: 2,
        sessionTypeCode: "theory",
        sessionTypeExtra: { category: "theory" },
        statusCode: "absent",
        statusExtra: { counts_as_present: false },
      },
    ];

    // Re-running over full dataset produces deterministic sums without leave
    const pass1 = aggregateRawAttendanceHours(raw, {
      hourComponents: SAMPLE_COMPONENTS,
      countLeaveAsPresent: false,
    });
    const pass2 = aggregateRawAttendanceHours([...raw, ...raw], {
      hourComponents: SAMPLE_COMPONENTS,
      countLeaveAsPresent: false,
    });

    assert.equal(pass1.get("100:5:1")?.hours, 1.5);
    assert.equal(pass1.get("100:5:2")?.hours, 2.25);
    assert.equal(pass2.get("100:5:1")?.hours, 1.5);
    assert.equal(pass2.get("100:5:2")?.hours, 2.25);

    // With countLeaveAsPresent = true, leave 1h adds cleanly
    const withLeave = aggregateRawAttendanceHours(raw, {
      hourComponents: SAMPLE_COMPONENTS,
      countLeaveAsPresent: true,
    });
    assert.equal(withLeave.get("100:5:1")?.hours, 2.5);
  });
});

describe("year-wise hours report model, totals & clinical placeholder", () => {
  it("computes component shortfalls, year totals, grand total, and final-year clinical placeholder", () => {
    const model = buildHoursReportModel({
      durationYears: 2,
      hourComponents: SAMPLE_COMPONENTS,
      courses: [
        {
          ccId: 11,
          courseId: 1,
          courseCode: "NUR101",
          courseTitle: "Anatomy",
          yearNo: 1,
          semesterNo: 1,
          isElective: false,
          sortOrder: 1,
          recommendedByComponentId: { 1: 60, 2: 20 },
        },
        {
          ccId: 12,
          courseId: 2,
          courseCode: "NUR201",
          courseTitle: "Medical Surgical Nursing",
          yearNo: 2,
          semesterNo: 3,
          isElective: false,
          sortOrder: 1,
          recommendedByComponentId: { 1: 80, 2: 40, 3: 100, 4: 50 },
        },
      ],
      enrollments: [
        {
          enrollmentId: 1001,
          yearNo: 1,
          batchId: 10,
          batchName: "Batch 2025",
          ayId: 1,
          ayLabel: "2025-26",
          rollNo: "R01",
        },
        {
          enrollmentId: 1002,
          yearNo: 2,
          batchId: 10,
          batchName: "Batch 2026",
          ayId: 2,
          ayLabel: "2026-27",
          rollNo: "R01",
        },
      ],
      studentHours: [
        {
          enrollmentId: 1001,
          ccId: 11,
          componentId: 1,
          obtainedHours: 45,
          source: "manual",
          reasonForManual: "Pre-ERP transfer",
        },
        {
          enrollmentId: 1001,
          ccId: 11,
          componentId: 2,
          obtainedHours: 20,
          source: "attendance",
          reasonForManual: null,
        },
        {
          enrollmentId: 1002,
          ccId: 12,
          componentId: 1,
          obtainedHours: 40,
          source: "attendance",
          reasonForManual: null,
        },
      ],
    });

    assert.equal(model.years.length, 2);

    const yr1 = model.years[0];
    assert.equal(yr1.totalRecommendedHours, 80);
    assert.equal(yr1.totalObtainedHours, 65);
    assert.equal(yr1.totalShortfallHours, 15);
    assert.equal(yr1.theoryTotal.shortfallHours, 15);
    assert.equal(yr1.practicalTotal.shortfallHours, 0);
    assert.equal(yr1.subjects[0].hasManualAdjustment, true);
    assert.equal(yr1.clinicalAndInternship, null);

    const yr2 = model.years[1];
    assert.equal(yr2.isFinalYear, true);
    assert.equal(yr2.totalRecommendedHours, 270);
    assert.equal(yr2.totalObtainedHours, 40);
    assert.equal(yr2.totalShortfallHours, 230);
    assert.ok(yr2.clinicalAndInternship, "Final year includes C16 placeholder block");
    assert.equal(yr2.clinicalAndInternship?.hasC16Data, false);
    assert.equal(yr2.clinicalAndInternship?.rows[0].recommendedHours, 100);
    assert.equal(yr2.clinicalAndInternship?.rows[1].recommendedHours, 50);

    // Grand totals across both years: Rec = 80 + 270 = 350, Obt = 65 + 40 = 105, SF = 245
    assert.equal(model.grandTotals.totalRecommendedHours, 350);
    assert.equal(model.grandTotals.totalObtainedHours, 105);
    assert.equal(model.grandTotals.totalShortfallHours, 245);
    assert.equal(model.grandTotals.completionPercentage, 30);
  });
});
